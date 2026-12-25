// Motorul offline: singurul care scrie în IndexedDB și singurul care vorbește cu /api/sync.
import { EDITABLE, buildViews, mergeDraft, missingRequired, nextStep, resolveDrafts } from './operations.js';

const RETRY_MS = 30000;
const DRAFT_DELAY_MS = 4000; // așteptăm o pauză în completare, ca să nu trimitem fiecare literă

// Scrierea este confirmată abia după ce a ajuns pe disc, nu doar în memoria sistemului.
const DURABLE = { durability: 'strict' };

// O eroare 4xx este definitivă pentru acea operație; restul se reîncearcă.
const isFinal = (error) => error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);

// Browserul raportează erorile de stocare în engleză și în termeni tehnici.
const isFull = (error) => error?.name === 'QuotaExceededError';
function readable(error) {
  if (isFull(error)) return new Error('Nu mai este spațiu pe dispozitiv, deci modificarea nu s-a salvat. Eliberează spațiu și încearcă din nou.', { cause: error });
  if (error instanceof DOMException) return new Error('Modificarea nu s-a putut salva pe dispozitiv. Reîncarcă pagina și încearcă din nou.', { cause: error });
  return error;
}

export function createEngine({
  db, api, journal, isOnline = () => navigator.onLine, withLock = (work) => work(),
  onLocalChange = () => {}, newId = () => crypto.randomUUID(), autoSync = true
}) {
  let state = {
    ready: false, inspections: [], templates: [], sites: [], queue: [], lastSyncAt: null,
    phase: isOnline() ? 'idle' : 'offline', // idle | syncing | offline | expired | error
    error: null
  };
  const listeners = new Set();
  let timer = null;
  let running = null;
  let stopped = false;
  let refreshing = Promise.resolve();

  const set = (patch) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  // Citirile se fac pe rând, ca una mai veche să nu o acopere pe cea nouă.
  const refresh = () => {
    refreshing = refreshing.then(read, read);
    return refreshing;
  };

  async function read() {
    const tx = db.transaction(['inspections', 'templates', 'sites', 'queue', 'meta']);
    const [bases, templates, sites, queue, lastSyncAt] = await Promise.all([
      tx.objectStore('inspections').getAll(), tx.objectStore('templates').getAll(),
      tx.objectStore('sites').getAll(), tx.objectStore('queue').getAll(), tx.objectStore('meta').get('lastSyncAt')
    ]);
    set({
      ready: true, templates, queue, lastSyncAt: lastSyncAt ?? null,
      sites: sites.sort((a, b) => a.name.localeCompare(b.name, 'ro', { numeric: true })),
      inspections: buildViews(bases, queue, { templates, sites })
    });
  }

  async function changed(delay) {
    await refresh();
    onLocalChange();
    schedule(delay);
  }

  function schedule(delay) {
    if (!autoSync || stopped) return;
    clearTimeout(timer);
    timer = setTimeout(sync, delay);
  }

  // ---- Acțiunile inspectorului: se scriu pe dispozitiv înainte de orice cerere ----

  const find = (id) => state.inspections.find((i) => i.id === id);

  function editable(id) {
    const view = find(id);
    if (!view || !EDITABLE.includes(view.status)) throw new Error('Inspecția nu mai poate fi modificată.');
    if (view.issue) throw new Error('Rezolvă întâi problema de sincronizare a acestei inspecții.');
    return view;
  }

  const operation = (type, inspectionId, payload, baseVersion) => ({
    operationId: newId(), type, inspectionId, payload, baseVersion, occurredAt: new Date().toISOString()
  });

  // O scriere locală: tot sau nimic, cu un mesaj pe înțeles dacă dispozitivul o refuză.
  async function write(stores, work) {
    try {
      const tx = db.transaction(stores, 'readwrite', DURABLE);
      tx.done.catch(() => {}); // eroarea ajunge la noi prin „work” sau prin await-ul de mai jos
      await work(tx);
      await tx.done;
    } catch (error) {
      throw readable(error);
    }
  }

  const append = (op) => write('queue', (tx) => tx.store.add(op));

  async function createInspection({ templateId, siteId, dueDate = null }) {
    const id = newId();
    await append(operation('CREATE_INSPECTION', id, { templateId, siteId, dueDate }, 0));
    await changed(0);
    return id;
  }

  // seenVersion = versiunea afișată când utilizatorul a început să modifice câmpul.
  async function saveDraft(id, changes, seenVersion = editable(id).version) {
    editable(id);
    const saved = journal.add({ id, changes, seenVersion }); // sincron, înainte de primul await
    try {
      await write('queue', async (tx) => {
        const last = (await tx.store.getAll()).filter((op) => op.inspectionId === id).at(-1);
        // Completăm ciorna din coadă doar dacă nu a plecat niciodată spre server: după o trimitere
        // fără răspuns, același operationId cu alt conținut ar fi refuzat.
        if (last?.type === 'SAVE_DRAFT' && !last.attempted && last.baseVersion === seenVersion) {
          await tx.store.put({ ...last, payload: mergeDraft(last.payload, changes), occurredAt: new Date().toISOString() });
        } else {
          await tx.store.add(operation('SAVE_DRAFT', id, changes, seenVersion));
        }
      });
    } catch (error) {
      // Utilizatorul a aflat că nu s-a salvat. Rămasă în jurnal, ciorna ar înlocui la următoarea pornire un răspuns mai nou.
      if (isFull(error.cause)) saved();
      throw error;
    }
    saved();
    await changed(DRAFT_DELAY_MS);
  }

  // Ciornele întrerupte de închiderea paginii. Dacă inspecția nu mai e editabilă, nu mai avem unde să le punem.
  const recover = () => journal.recover(({ id, changes, seenVersion }) => saveDraft(id, changes, seenVersion).catch(() => {}));

  async function submit(id) {
    const view = editable(id);
    if (missingRequired(view.template.items, view.answers).length) {
      throw new Error('Mai sunt întrebări obligatorii fără răspuns.');
    }
    await append(operation('SUBMIT', id, {}, view.version));
    await changed(0);
  }

  async function addPhoto(id, { itemId = null, mime, bytes }) {
    const view = editable(id);
    const photoId = newId();
    await write(['queue', 'photos'], async (tx) => {
      await tx.objectStore('photos').put({ id: photoId, inspectionId: id, mime, bytes });
      await tx.objectStore('queue').add(operation('ADD_PHOTO', id, { id: photoId, itemId }, view.version));
    });
    await changed(DRAFT_DELAY_MS);
    return photoId;
  }

  async function removePhoto(id, photoId) {
    const view = editable(id);
    const tx = db.transaction(['queue', 'photos'], 'readwrite', DURABLE);
    const queue = tx.objectStore('queue');
    const added = (await queue.getAll()).find((op) => op.type === 'ADD_PHOTO' && op.payload.id === photoId);
    if (added && !added.attempted) await queue.delete(added.seq);
    else await queue.add(operation('REMOVE_PHOTO', id, { id: photoId }, view.version));
    if (!added?.attempted) await tx.objectStore('photos').delete(photoId);
    await tx.done;
    await changed(DRAFT_DELAY_MS);
  }

  async function getPhoto(inspectionId, photoId) {
    const local = await db.get('photos', photoId);
    if (local) return new Blob([local.bytes], { type: local.mime });
    const blob = await api.get(`/inspections/${inspectionId}/photos/${photoId}`);
    await db.put('photos', { id: photoId, inspectionId, mime: blob.type, bytes: await blob.arrayBuffer() });
    return blob;
  }

  // ---- Probleme de sincronizare: nimic nu se pierde fără alegerea utilizatorului ----

  async function rewrite(id, plan) {
    await write('queue', async (tx) => {
      const ops = (await tx.store.getAll()).filter((op) => op.inspectionId === id);
      if (!ops.some((op) => op.issue)) return;
      const { remove, add = [] } = plan(ops);
      for (const op of remove) await tx.store.delete(op.seq);
      for (const op of add) await tx.store.add(op);
    });
    await changed(0);
  }

  const resolveConflict = (id, choices) => rewrite(id, (ops) => ({
    remove: ops.filter((op) => op.type === 'SAVE_DRAFT' || op.type === 'SUBMIT'),
    add: resolveDrafts(ops, choices, newId)
  }));

  // Renunță la ce a fost refuzat. O fotografie sau o trimitere refuzată nu afectează răspunsurile;
  // o ciornă refuzată definitiv înseamnă că inspecția nu mai acceptă nimic de pe acest dispozitiv.
  const discard = (id) => rewrite(id, (ops) => {
    const failed = ops.find((op) => op.issue);
    return { remove: ['SAVE_DRAFT', 'CREATE_INSPECTION'].includes(failed.type) ? ops : [failed] };
  });

  // Serverul ține minte refuzul după operationId, deci o nouă încercare are nevoie de alt identificator.
  async function retry(id) {
    const tx = db.transaction('queue', 'readwrite', DURABLE);
    const failed = (await tx.store.getAll()).find((op) => op.inspectionId === id && op.issue);
    if (failed) {
      const { issue: _issue, attempted: _attempted, ...op } = failed;
      await tx.store.put({ ...op, operationId: newId() });
    }
    await tx.done;
    await changed(0);
  }

  // ---- Sincronizarea ----

  // Marchează operațiile ca trimise înainte de cerere: din acest moment conținutul lor nu se mai schimbă.
  async function claim() {
    const tx = db.transaction('queue', 'readwrite', DURABLE);
    const step = nextStep(await tx.store.getAll());
    for (const op of step?.batch ?? (step ? [step.photo] : [])) await tx.store.put({ ...op, attempted: true });
    await tx.done;
    return step;
  }

  const storeIfNewer = async (store, inspection) => {
    const current = await store.get(inspection.id);
    if (!current || inspection.version >= current.version) await store.put(inspection);
  };

  async function finish(op, issue, tx) {
    const queue = tx.objectStore('queue');
    const current = await queue.get(op.seq);
    if (current?.operationId !== op.operationId) return; // utilizatorul a renunțat la ea între timp
    if (issue) await queue.put({ ...current, issue });
    else await queue.delete(op.seq);
  }

  async function sendBatch(batch) {
    const { results, inspections } = await api.post('/sync', {
      operations: batch.map(({ operationId, type, inspectionId, baseVersion, occurredAt, payload }) =>
        ({ operationId, type, inspectionId, baseVersion, occurredAt, payload }))
    });
    const byId = new Map(results.map((r) => [r.operationId, r]));
    const tx = db.transaction(['queue', 'inspections'], 'readwrite', DURABLE);
    for (const op of batch) {
      const result = byId.get(op.operationId);
      if (result.status === 'SKIPPED') continue; // depinde de o operație refuzată mai sus
      await finish(op, result.status === 'APPLIED' ? null : { status: result.status, error: result.error }, tx);
    }
    for (const inspection of inspections) await storeIfNewer(tx.objectStore('inspections'), inspection);
    await tx.done;
  }

  async function sendPhoto(op) {
    const { id, itemId } = op.payload;
    const url = `/inspections/${op.inspectionId}/photos/${id}`;
    let issue = null;
    try {
      if (op.type === 'REMOVE_PHOTO') {
        await api.delete(url);
      } else {
        const photo = await db.get('photos', id);
        if (photo) await api.putImage(`${url}${itemId ? `?itemId=${itemId}` : ''}`, photo.bytes, photo.mime);
      }
    } catch (error) {
      if (!isFinal(error)) throw error;
      issue = { status: 'REJECTED', error: { code: error.code, message: error.message } };
    }
    const tx = db.transaction(['queue', 'inspections'], 'readwrite', DURABLE);
    await finish(op, issue, tx);
    const bases = tx.objectStore('inspections');
    const base = await bases.get(op.inspectionId);
    if (base && !issue) {
      // Nu ridicăm versiunea: între timp pot exista modificări străine pe care nu le-am văzut.
      const photos = base.photos.filter((p) => p.id !== id);
      await bases.put({ ...base, photos: op.type === 'ADD_PHOTO' ? [...photos, { id, itemId }] : photos });
    }
    await tx.done;
  }

  async function push() {
    for (let step = await claim(); step && !stopped; step = await claim()) {
      if (step.photo) await sendPhoto(step.photo);
      else await sendBatch(step.batch);
      await refresh();
    }
  }

  async function pull() {
    const snapshot = await api.get('/sync/snapshot');
    const tx = db.transaction(['inspections', 'templates', 'sites', 'queue', 'photos', 'meta'], 'readwrite');
    const inspections = tx.objectStore('inspections');
    const queue = await tx.objectStore('queue').getAll();
    const keep = new Set([...snapshot.inspections, ...queue.map((op) => ({ id: op.inspectionId }))].map((i) => i.id));
    for (const id of await inspections.getAllKeys()) if (!keep.has(id)) await inspections.delete(id);
    for (const inspection of snapshot.inspections) await storeIfNewer(inspections, inspection);
    for (const name of ['templates', 'sites']) {
      await tx.objectStore(name).clear();
      for (const row of snapshot[name]) await tx.objectStore(name).put(row);
    }
    // Fotografiile rămân pe dispozitiv doar cât timp le mai folosește o inspecție.
    const used = new Set([
      ...(await inspections.getAll()).flatMap((i) => i.photos), ...queue.filter((op) => op.type === 'ADD_PHOTO').map((op) => op.payload)
    ].map((p) => p.id));
    const photos = tx.objectStore('photos');
    for (const id of await photos.getAllKeys()) if (!used.has(id)) await photos.delete(id);
    await tx.objectStore('meta').put(new Date().toISOString(), 'lastSyncAt');
    await tx.done;
  }

  async function run() {
    if (!isOnline()) return set({ phase: 'offline', error: null });
    set({ phase: 'syncing', error: null });
    try {
      // Un singur tab sincronizează la un moment dat.
      await withLock(async () => { await push(); await pull(); });
      if (stopped) return undefined;
      await refresh();
      set({ phase: 'idle' });
      onLocalChange();
      if (nextStep(state.queue)) schedule(500); // s-a mai adăugat ceva în timpul trimiterii
    } catch (error) {
      if (stopped) return undefined;
      await refresh();
      if (error.status === 401) return set({ phase: 'expired' });
      set(error.status === 0 ? { phase: 'offline' } : { phase: 'error', error: isFull(error) ? 'Nu mai este spațiu pe dispozitiv. Sincronizarea se reia după ce eliberezi.' : error.message });
      schedule(RETRY_MS);
    }
    return undefined;
  }

  function sync() {
    if (stopped) return Promise.resolve();
    clearTimeout(timer);
    running ??= run().finally(() => { running = null; });
    return running;
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    refresh, recover, sync, createInspection, saveDraft, submit, addPhoto, removePhoto, getPhoto, resolveConflict, discard, retry,
    goOffline: () => set({ phase: 'offline', error: null }),
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
      db.close();
    }
  };
}
