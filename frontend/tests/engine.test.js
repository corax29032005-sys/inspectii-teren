// Motorul offline împreună cu backendul real (Express + SQLite pe disc), fără mock-uri de API.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PNG, createContext, listen } from '../../backend/__tests__/helpers/setup.js';
import { deleteLocalDb } from '../src/offline/db.js';
import { openDevice } from './device.js';

let ctx;
let server;
const devices = [];
const open = async (...args) => {
  const device = await openDevice(ctx, server, ...args);
  devices.push(device);
  return device;
};
const onServer = async (id, user = 'ana') => (await ctx.as(user).get(`/inspections/${id}`)).body;
const history = async (id) => (await ctx.as('manager').get(`/inspections/${id}/history`)).body.map((e) => e.type);
const valueOf = (inspection, item) => inspection.answers.find((a) => a.itemId === item.id)?.value;

beforeAll(async () => { ctx = await createContext(); server = await listen(ctx.app); });
afterAll(async () => {
  await Promise.all(devices.map((d) => d.engine.stop()));
  await server.close();
  await ctx.close();
});

describe('lucrul fără rețea', () => {
  it('creează, completează și trimite offline; totul supraviețuiește reîncărcării și ajunge o singură dată', async () => {
    let phone = await open();
    await phone.engine.sync();
    phone.net.online = false;
    const id = await phone.engine.createInspection({ templateId: ctx.template.id, siteId: ctx.site.id });
    for (const { itemId, value } of ctx.fullAnswers()) await phone.answer(id, { id: itemId }, value);
    await phone.engine.saveDraft(id, { notes: 'Completată în subsol' });
    await phone.engine.submit(id);
    await phone.engine.sync();
    expect(phone.engine.getState().phase).toBe('offline');
    expect(phone.net.calls.filter(([, path]) => path === '/sync')).toHaveLength(0);

    phone = await phone.reload();
    devices.push(phone);
    expect(phone.get(id)).toMatchObject({ status: 'SUBMITTED', notes: 'Completată în subsol', onServer: false });
    // Ciornele nesosite la server s-au comasat într-una singură.
    expect(phone.queue().map((o) => o.type)).toEqual(['CREATE_INSPECTION', 'SAVE_DRAFT', 'SUBMIT']);

    await phone.engine.sync();
    expect(phone.engine.getState()).toMatchObject({ phase: 'idle', queue: [] });
    expect(await onServer(id)).toMatchObject({ status: 'SUBMITTED', score: 100, notes: 'Completată în subsol' });
    expect(await history(id)).toEqual(['CREATED', 'DRAFT_SAVED', 'SUBMITTED']);
  });

  it('refuză o trimitere incompletă și modificarea după trimitere', async () => {
    const phone = await open();
    await phone.engine.sync();
    const id = await phone.engine.createInspection({ templateId: ctx.template.id, siteId: ctx.site.id });
    await expect(phone.engine.submit(id)).rejects.toThrow('obligatorii');
    await phone.engine.saveDraft(id, { answers: ctx.fullAnswers() });
    await phone.engine.submit(id);
    await expect(phone.answer(id, ctx.items.safe, false)).rejects.toThrow('nu mai poate fi modificată');
  });
});

it('pagina închisă chiar în timpul salvării: răspunsul se recuperează la redeschidere', async () => {
  const { id } = await ctx.assign();
  const phone = await open();
  await phone.engine.sync();
  phone.db.transaction = () => { throw new Error('pagina s-a închis'); }; // IndexedDB nu mai apucă să scrie
  await expect(phone.answer(id, ctx.items.safe, false)).rejects.toThrow('închis');
  const again = await open('ana', phone.disk);
  expect(valueOf(again.get(id), ctx.items.safe)).toBe(false);
  expect(again.disk.storage.length).toBe(0);
  await again.engine.sync();
  expect(valueOf(await onServer(id), ctx.items.safe)).toBe(false);
});

it('memorie plină: anunță, iar varianta nesalvată nu înlocuiește mai târziu un răspuns nou', async () => {
  const { id } = await ctx.assign();
  const phone = await open();
  await phone.engine.sync();
  const { add, put } = IDBObjectStore.prototype;
  const full = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
  Object.assign(IDBObjectStore.prototype, { add: full, put: full });
  await expect(phone.answer(id, ctx.items.safe, false)).rejects.toThrow('Nu mai este spațiu pe dispozitiv');
  await phone.engine.sync();
  expect(phone.engine.getState()).toMatchObject({ phase: 'error', error: expect.stringContaining('Sincronizarea se reia') });
  Object.assign(IDBObjectStore.prototype, { add, put });
  await phone.answer(id, ctx.items.safe, true);
  const again = await phone.reload();
  expect(valueOf(again.get(id), ctx.items.safe)).toBe(true);
});

describe('retransmisii', () => {
  it('răspuns pierdut: retrimite aceleași operationId și nu se dublează nimic', async () => {
    let phone = await open();
    await phone.engine.sync();
    const id = await phone.engine.createInspection({ templateId: ctx.template.id, siteId: ctx.site.id });
    await phone.answer(id, ctx.items.safe, true);
    phone.net.dropResponse = true;
    await phone.engine.sync();
    expect(phone.engine.getState().phase).toBe('offline');
    const sent = phone.queue().map((o) => o.operationId);
    expect(sent).toHaveLength(2);

    phone = await phone.reload();
    devices.push(phone);
    expect(phone.queue().map((o) => o.operationId)).toEqual(sent);
    await phone.engine.sync();
    expect(phone.queue()).toEqual([]);
    expect(await history(id)).toEqual(['CREATED', 'DRAFT_SAVED']);
  });

  it('o modificare făcută după un răspuns pierdut devine operație nouă', async () => {
    const { id } = await ctx.assign();
    const phone = await open();
    await phone.engine.sync();
    await phone.answer(id, ctx.items.safe, true);
    phone.net.dropResponse = true;
    await phone.engine.sync();
    await phone.answer(id, ctx.items.safe, false);
    expect(phone.queue().filter((o) => o.inspectionId === id)).toHaveLength(2);
    await phone.engine.sync();
    expect(phone.queue()).toEqual([]);
    expect(valueOf(await onServer(id), ctx.items.safe)).toBe(false);
  });

  it('ce se completează în timpul trimiterii nu se pierde', async () => {
    const { id } = await ctx.assign();
    const phone = await open();
    await phone.engine.sync();
    await phone.answer(id, ctx.items.temp, 3);
    phone.net.before = async (_method, path) => {
      if (path !== '/sync') return;
      phone.net.before = null;
      await phone.answer(id, ctx.items.temp, 4);
    };
    await phone.engine.sync();
    expect(valueOf(phone.get(id), ctx.items.temp)).toBe(4);
    await phone.engine.sync();
    expect(valueOf(await onServer(id), ctx.items.temp)).toBe(4);
  });
});

describe('conflicte între două dispozitive', () => {
  // Telefonul trimite primul; tableta are aceeași inspecție, la versiunea veche.
  async function twoDevices() {
    const { id } = await ctx.assign();
    const phone = await open();
    const tablet = await open();
    await phone.engine.sync();
    await tablet.engine.sync();
    return { id, phone, tablet };
  }

  it('întrebări diferite se îmbină fără să întrebe', async () => {
    const { id, phone, tablet } = await twoDevices();
    await phone.answer(id, ctx.items.safe, true);
    await tablet.answer(id, ctx.items.temp, 4);
    await phone.engine.sync();
    await tablet.engine.sync();
    expect(tablet.get(id)).toMatchObject({ issue: null, pending: 0 });
    expect(valueOf(tablet.get(id), ctx.items.safe)).toBe(true);
    expect(valueOf(tablet.get(id), ctx.items.temp)).toBe(4);
  });

  it.each([['mine', false], ['server', true]])('aceeași întrebare: utilizatorul alege „%s”', async (choice, expected) => {
    const { id, phone, tablet } = await twoDevices();
    await phone.answer(id, ctx.items.safe, true);
    await tablet.answer(id, ctx.items.safe, false);
    await phone.engine.sync();
    await tablet.engine.sync();
    const { issue } = tablet.get(id);
    expect(issue.issue.status).toBe('CONFLICT');
    expect(issue.issue.error.details.conflicts).toMatchObject([{ value: { value: false }, serverValue: { value: true } }]);
    expect(valueOf(await onServer(id), ctx.items.safe)).toBe(true); // nimic suprascris
    await expect(tablet.answer(id, ctx.items.temp, 1)).rejects.toThrow('Rezolvă întâi');

    await tablet.engine.resolveConflict(id, { [`answer:${ctx.items.safe.id}`]: choice });
    await tablet.engine.sync();
    expect(tablet.get(id)).toMatchObject({ issue: null, pending: 0 });
    expect(valueOf(await onServer(id), ctx.items.safe)).toBe(expected);
  });

  it('rezolvarea unui câmp nu suprascrie pe tăcute alt câmp schimbat de celălalt dispozitiv', async () => {
    const { id, phone, tablet } = await twoDevices();
    await phone.engine.saveDraft(id, { answers: [{ itemId: ctx.items.safe.id, value: true, note: '' }, { itemId: ctx.items.temp.id, value: 5, note: '' }] });
    await phone.engine.sync();
    // Tableta a încercat să trimită prima ciornă fără rețea, deci a doua este o operație separată.
    await tablet.answer(id, ctx.items.safe, false);
    tablet.net.before = async (_method, path) => { if (path === '/sync') throw Object.assign(new Error(), { status: 0 }); };
    await tablet.engine.sync();
    tablet.net.before = null;
    await tablet.answer(id, ctx.items.temp, 1);
    await tablet.engine.sync();

    await tablet.engine.resolveConflict(id, { [`answer:${ctx.items.safe.id}`]: 'mine' });
    await tablet.engine.sync();
    expect(valueOf(await onServer(id), ctx.items.safe)).toBe(false);
    expect(valueOf(await onServer(id), ctx.items.temp)).toBe(5); // încă valoarea telefonului
    expect(tablet.get(id).issue.issue.error.details.conflicts.map((c) => c.itemId)).toEqual([ctx.items.temp.id]);

    await tablet.engine.resolveConflict(id, { [`answer:${ctx.items.temp.id}`]: 'server' });
    await tablet.engine.sync();
    expect(tablet.get(id)).toMatchObject({ issue: null, pending: 0 });
    expect(valueOf(tablet.get(id), ctx.items.temp)).toBe(5);
  });

  it('trimiterea cu modificări nevăzute se oprește; după revizuire se poate relua', async () => {
    const { id, phone, tablet } = await twoDevices();
    await tablet.engine.saveDraft(id, { answers: ctx.fullAnswers() });
    await tablet.engine.sync();
    await phone.engine.sync();
    await tablet.engine.saveDraft(id, { notes: 'adăugat de pe tabletă' });
    await tablet.engine.sync();
    await phone.engine.submit(id);
    await phone.engine.sync();
    expect(phone.get(id).issue.type).toBe('SUBMIT');
    expect(phone.get(id)).toMatchObject({ status: 'IN_PROGRESS', notes: 'adăugat de pe tabletă' });

    await phone.engine.discard(id);
    await phone.engine.submit(id);
    await phone.engine.sync();
    expect((await onServer(id)).status).toBe('SUBMITTED');
  });
});

describe('operații refuzate', () => {
  it('inspecție anulată cât timp telefonul era offline: anunță, apoi renunță curat', async () => {
    const { id } = await ctx.assign();
    const phone = await open();
    await phone.engine.sync();
    await phone.answer(id, ctx.items.safe, true);
    await ctx.as('manager').post(`/inspections/${id}/transitions`).send({ action: 'cancel', baseVersion: 1, reason: 'Închis' });
    const other = await phone.engine.createInspection({ templateId: ctx.template.id, siteId: ctx.site.id });
    await phone.engine.sync();
    expect(phone.get(id).issue.issue).toMatchObject({ status: 'REJECTED', error: { code: 'INVALID_STATE' } });
    expect((await onServer(other)).status).toBe('ASSIGNED'); // celelalte inspecții nu sunt blocate
    await phone.engine.discard(id);
    await phone.engine.sync();
    expect(phone.get(id)).toBeUndefined();
  });

  it('un refuz temporar se poate relua cu alt operationId', async () => {
    const phone = await open();
    await phone.engine.sync();
    await ctx.as('manager').patch(`/templates/${ctx.template.id}`).send({ active: false });
    const id = await phone.engine.createInspection({ templateId: ctx.template.id, siteId: ctx.site.id });
    await phone.engine.sync();
    expect(phone.get(id).issue.issue.status).toBe('REJECTED');
    await ctx.as('manager').patch(`/templates/${ctx.template.id}`).send({ active: true });
    await phone.engine.retry(id);
    await phone.engine.sync();
    expect((await onServer(id)).status).toBe('ASSIGNED');
  });

  it('sesiune expirată: coada rămâne și pleacă după o nouă autentificare', async () => {
    const { id } = await ctx.assign('dan');
    const phone = await open('dan');
    await phone.engine.sync();
    await phone.answer(id, ctx.items.safe, true);
    const token = ctx.tokens.dan;
    ctx.tokens.dan = 'expirat';
    await phone.engine.sync();
    expect(phone.engine.getState().phase).toBe('expired');
    expect(phone.queue()).toHaveLength(1);
    ctx.tokens.dan = token;
    await phone.engine.sync();
    expect(phone.queue()).toEqual([]);
  });

  it('eroare de server: păstrează coada și arată mesajul', async () => {
    const { id } = await ctx.assign();
    const phone = await open();
    await phone.engine.sync();
    await phone.answer(id, ctx.items.safe, true);
    phone.net.before = async () => { throw Object.assign(new Error('A apărut o eroare.'), { status: 500 }); };
    await phone.engine.sync();
    expect(phone.engine.getState()).toMatchObject({ phase: 'error', error: 'A apărut o eroare.' });
    expect(phone.queue()).toHaveLength(1);
  });
});

describe('fotografii', () => {
  const photo = { mime: 'image/png', bytes: new Uint8Array(PNG).buffer };

  it('pleacă înainte de trimitere, iar un răspuns pierdut nu le dublează', async () => {
    const { id } = await ctx.assign();
    const phone = await open();
    await phone.engine.sync();
    phone.net.online = false;
    await phone.engine.saveDraft(id, { answers: ctx.fullAnswers() });
    const photoId = await phone.engine.addPhoto(id, { ...photo, itemId: ctx.items.safe.id });
    await phone.engine.submit(id);
    phone.net.online = true;
    phone.net.before = async (method) => { if (method === 'putImage') { phone.net.before = null; phone.net.dropResponse = true; } };
    await phone.engine.sync();
    expect(phone.queue().map((o) => o.type)).toEqual(['ADD_PHOTO', 'SUBMIT']);
    await phone.engine.sync();
    const saved = await onServer(id);
    expect(saved.status).toBe('SUBMITTED');
    expect(saved.photos).toMatchObject([{ id: photoId, itemId: ctx.items.safe.id }]);
  });

  it('se deschid offline după ce au fost văzute o dată și dispar când sunt șterse', async () => {
    const { id } = await ctx.assign();
    const phone = await open();
    const tablet = await open();
    await phone.engine.sync();
    const photoId = await phone.engine.addPhoto(id, photo);
    await phone.engine.sync();
    await tablet.engine.sync();
    expect((await tablet.engine.getPhoto(id, photoId)).size).toBe(PNG.length);
    tablet.net.before = async () => { throw new Error('fără rețea'); };
    expect((await tablet.engine.getPhoto(id, photoId)).type).toBe('image/png');

    await phone.engine.removePhoto(id, photoId);
    expect(phone.get(id).photos).toEqual([]);
    await phone.engine.sync();
    expect((await onServer(id)).photos).toEqual([]);
  });

  it('o fotografie netrimisă se șterge fără cerere; una refuzată nu afectează răspunsurile', async () => {
    const { id } = await ctx.assign();
    const phone = await open();
    await phone.engine.sync();
    const unsent = await phone.engine.addPhoto(id, photo);
    await phone.engine.removePhoto(id, unsent);
    expect(phone.queue()).toEqual([]);

    await phone.answer(id, ctx.items.safe, true);
    await phone.engine.addPhoto(id, { mime: 'image/png', bytes: new TextEncoder().encode('nu e imagine').buffer });
    await phone.engine.sync();
    expect(phone.get(id).issue.issue.error.code).toBe('UNSUPPORTED_IMAGE');
    await phone.engine.discard(id);
    await phone.engine.sync();
    expect(phone.get(id)).toMatchObject({ issue: null, photos: [] });
    expect(valueOf(await onServer(id), ctx.items.safe)).toBe(true);
  });
});

it('două conturi pe același telefon nu își văd datele', async () => {
  const { id } = await ctx.assign('ana');
  const ana = await open('ana');
  await ana.engine.sync();
  await ana.answer(id, ctx.items.safe, true);
  const dan = await open('dan', ana.disk);
  expect(dan.engine.getState().inspections).toEqual([]);
  await dan.engine.sync();
  expect(dan.get(id)).toBeUndefined();
  expect(dan.deviceId).not.toBe(ana.deviceId);

  // Ștergerea datelor unui cont închide conexiunile deschise și nu îl afectează pe celălalt.
  globalThis.indexedDB = ana.disk;
  await deleteLocalDb('dan');
  expect((await ana.db.getAll('queue'))).toHaveLength(1);
});
