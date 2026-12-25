// Client offline de referință: arată frontendului ce trebuie să facă și este folosit în teste și demo.
// Păstrează totul într-un fișier JSON; în browser, locul lui îl ia IndexedDB.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

export class OfflineClient {
  constructor(file, baseUrl) {
    this.file = file;
    this.baseUrl = baseUrl;
    this.online = true;
    // La „reîncărcarea paginii” starea se citește din nou de pe disc.
    this.state = fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, 'utf8'))
      : { deviceId: randomUUID(), token: null, inspections: {}, templates: [], sites: [], queue: [], issues: [] };
  }

  save() { fs.writeFileSync(this.file, JSON.stringify(this.state)); }

  async request(method, path, body, headers = {}) {
    if (!this.online) throw new Error('OFFLINE');
    const response = await fetch(`${this.baseUrl}/api${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json', 'X-Device-Id': this.state.deviceId,
        ...(this.state.token && { Authorization: `Bearer ${this.state.token}` }), ...headers
      },
      ...(body && { body: JSON.stringify(body) })
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error.message), { status: response.status, ...data.error });
    return data;
  }

  async login(email, password) {
    this.state.token = (await this.request('POST', '/auth/login', { email, password })).token;
    this.save();
  }

  // Descarcă datele de lucru, fără să atingă inspecțiile cu modificări netrimise.
  async pull() {
    const { inspections, templates, sites } = await this.request('GET', '/sync/snapshot');
    const pending = this.pendingIds();
    const kept = Object.entries(this.state.inspections).filter(([id]) => pending.has(id));
    this.state.inspections = { ...Object.fromEntries(inspections.map((i) => [i.id, i])), ...Object.fromEntries(kept) };
    Object.assign(this.state, { templates, sites });
    this.save();
  }

  pendingIds() { return new Set([...this.state.queue, ...this.state.issues.map((i) => i.operation)].map((op) => op.inspectionId)); }

  enqueue(type, inspectionId, payload = {}) {
    // baseVersion = ultima versiune primită de la server; 0 dacă inspecția nu a ajuns încă acolo.
    this.state.queue.push({
      operationId: randomUUID(), type, inspectionId, payload,
      baseVersion: this.state.inspections[inspectionId].version, occurredAt: new Date().toISOString()
    });
    this.save();
  }

  create(templateId, siteId) {
    const id = randomUUID();
    this.state.inspections[id] = { id, templateId, siteId, version: 0, status: 'ASSIGNED', answers: [], notes: '' };
    this.enqueue('CREATE_INSPECTION', id, { templateId, siteId });
    return id;
  }

  saveDraft(id, changes) {
    const local = this.state.inspections[id];
    for (const answer of changes.answers ?? []) {
      local.answers = [...local.answers.filter((a) => a.itemId !== answer.itemId), answer];
    }
    if (changes.notes !== undefined) local.notes = changes.notes;
    local.status = 'IN_PROGRESS';
    this.enqueue('SAVE_DRAFT', id, changes);
  }

  submit(id) {
    this.state.inspections[id].status = 'SUBMITTED';
    this.enqueue('SUBMIT', id);
  }

  // Dacă rețeaua cade, coada rămâne neschimbată și se retrimite cu aceleași operationId.
  async sync(headers) {
    const blocked = new Set(this.state.issues.map((i) => i.operation.inspectionId));
    const operations = this.state.queue.filter((op) => !blocked.has(op.inspectionId)).slice(0, 50);
    if (!operations.length) return [];
    const { results, inspections } = await this.request('POST', '/sync', { operations }, headers);

    const byId = new Map(results.map((r) => [r.operationId, r]));
    for (const operation of operations) {
      const result = byId.get(operation.operationId);
      if (result.status === 'SKIPPED') continue;
      this.state.queue = this.state.queue.filter((op) => op.operationId !== operation.operationId);
      if (result.status !== 'APPLIED') this.state.issues.push({ operation, result });
    }
    const pending = this.pendingIds();
    for (const inspection of inspections) {
      if (!pending.has(inspection.id)) this.state.inspections[inspection.id] = inspection;
    }
    this.save();
    return results;
  }

  // Utilizatorul alege varianta lui sau pe cea de pe server pentru câmpurile aflate în conflict.
  resolve(operationId, choice) {
    const index = this.state.issues.findIndex((i) => i.operation.operationId === operationId);
    const [{ operation, result }] = this.state.issues.splice(index, 1);
    const { version, conflicts } = result.error.details;
    const asked = new Set(conflicts.map((c) => c.field));
    const pick = (payload, keep) => ({
      ...(payload.answers && { answers: payload.answers.filter((a) => keep(`answer:${a.itemId}`)) }),
      ...(payload.notes !== undefined && keep('notes') && { notes: payload.notes })
    });
    const isEmpty = (payload) => !payload.answers?.length && payload.notes === undefined;
    const same = (op) => op.inspectionId === operation.inspectionId;
    const later = this.state.queue.filter((op) => same(op) && op.type === 'SAVE_DRAFT');

    // „mine” înseamnă ultima valoare locală, chiar dacă a fost scrisă într-o ciornă ulterioară.
    const answers = new Map([operation, ...later].flatMap((op) => op.payload.answers ?? [])
      .filter((a) => asked.has(`answer:${a.itemId}`)).map((a) => [a.itemId, a]));
    const mine = {
      answers: [...answers.values()],
      ...(asked.has('notes') && { notes: [operation, ...later].map((op) => op.payload.notes).filter((n) => n !== undefined).at(-1) })
    };
    const rest = pick(operation.payload, (field) => !asked.has(field));
    const payload = choice === 'server' ? rest : { ...rest, ...mine, answers: [...(rest.answers ?? []), ...mine.answers] };

    // Conținutul s-a schimbat, deci este o operație nouă. Pornește de la versiunea pe care utilizatorul tocmai a văzut-o.
    const next = operation.type === 'SAVE_DRAFT' && isEmpty(payload)
      ? [] : [{ ...operation, operationId: randomUUID(), payload, baseVersion: version }];
    this.state.queue = [...next, ...this.state.queue.flatMap((op) => {
      if (!same(op)) return [op];
      if (op.type !== 'SAVE_DRAFT') return [{ ...op, baseVersion: version }];
      // Ciornele următoare își păstrează baseVersion. Ridicată, ar suprascrie pe tăcute un câmp
      // schimbat de celălalt dispozitiv, despre care utilizatorul nu a fost încă întrebat.
      const left = pick(op.payload, (field) => !asked.has(field));
      return isEmpty(left) ? [] : [{ ...op, payload: left }];
    })];
    this.save();
  }
}
