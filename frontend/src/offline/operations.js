// Reguli pure despre coada offline: fără IndexedDB și fără rețea, deci ușor de testat.
//
// Pe dispozitiv păstrăm doar două lucruri: ultima variantă primită de la server („base”)
// și coada de operații netrimise. Ce vede inspectorul = base + operațiile aplicate în ordine.

export const EDITABLE = ['ASSIGNED', 'IN_PROGRESS', 'REJECTED'];
const MAX_BATCH = 50;          // limita din contractul /api/sync
const MAX_BATCH_CHARS = 400000; // sub limita de 1 MB a serverului, chiar și cu diacritice

const isPhoto = (op) => op.type === 'ADD_PHOTO' || op.type === 'REMOVE_PHOTO';
const isEmpty = (value) => value == null || (typeof value === 'string' && value.trim() === '');

export const missingRequired = (items, answers) => {
  const values = new Map(answers.map((a) => [a.itemId, a.value]));
  return items.filter((item) => item.required && isEmpty(values.get(item.id)));
};

// Două modificări succesive devin una singură; pentru fiecare câmp câștigă ultima.
export function mergeDraft(older, newer) {
  const answers = new Map([...(older.answers ?? []), ...(newer.answers ?? [])].map((a) => [a.itemId, a]));
  const notes = newer.notes ?? older.notes;
  return { ...(answers.size && { answers: [...answers.values()] }), ...(notes !== undefined && { notes }) };
}

function apply(view, op, catalog) {
  const { payload } = op;
  switch (op.type) {
    case 'CREATE_INSPECTION':
      // Dacă serverul o are deja, varianta lui este mai completă.
      return view ?? {
        id: op.inspectionId, version: 0, status: 'ASSIGNED', notes: '', answers: [], photos: [],
        dueDate: payload.dueDate ?? null, templateId: payload.templateId, siteId: payload.siteId,
        template: catalog.templates.find((t) => t.id === payload.templateId),
        site: catalog.sites.find((s) => s.id === payload.siteId)
      };
    case 'SAVE_DRAFT':
      return { ...view, ...mergeDraft(view, payload), status: 'IN_PROGRESS' };
    case 'ADD_PHOTO':
      return { ...view, status: 'IN_PROGRESS', photos: [...view.photos.filter((p) => p.id !== payload.id), { ...payload, pending: true }] };
    case 'REMOVE_PHOTO':
      return { ...view, status: 'IN_PROGRESS', photos: view.photos.filter((p) => p.id !== payload.id) };
    case 'SUBMIT':
      // O trimitere refuzată nu contează: inspecția a rămas de completat.
      return op.issue ? view : { ...view, status: 'SUBMITTED' };
    default:
      return view;
  }
}

export function buildViews(bases, queue, catalog) {
  const baseById = new Map(bases.map((b) => [b.id, b]));
  const ids = new Set([...baseById.keys(), ...queue.map((op) => op.inspectionId)]);
  return [...ids].flatMap((id) => {
    const base = baseById.get(id);
    const ops = queue.filter((op) => op.inspectionId === id);
    const view = ops.reduce((current, op) => (current || op.type === 'CREATE_INSPECTION' ? apply(current, op, catalog) : current), base);
    if (!view) return [];
    return [{ ...view, onServer: Boolean(base), pending: ops.length, issue: ops.find((op) => op.issue) ?? null }];
  });
}

// Ce trimitem acum: o fotografie sau un pachet de operații, păstrând ordinea din coadă.
// Inspecțiile cu o problemă nerezolvată așteaptă; celelalte merg mai departe.
export function nextStep(queue) {
  const blocked = new Set(queue.filter((op) => op.issue).map((op) => op.inspectionId));
  const ready = queue.filter((op) => !blocked.has(op.inspectionId));
  if (!ready.length) return null;
  if (isPhoto(ready[0])) return { photo: ready[0] };
  const batch = [];
  let size = 0;
  for (const op of ready) {
    size += JSON.stringify(op.payload).length;
    if (isPhoto(op) || batch.length === MAX_BATCH || (batch.length && size > MAX_BATCH_CHARS)) break;
    batch.push(op);
  }
  return { batch };
}

const without = (payload, fields) => ({
  ...(payload.answers && { answers: payload.answers.filter((a) => !fields.has(`answer:${a.itemId}`)) }),
  ...(payload.notes !== undefined && !fields.has('notes') && { notes: payload.notes })
});
const only = (payload, fields) => ({
  ...(payload.answers && { answers: payload.answers.filter((a) => fields.has(`answer:${a.itemId}`)) }),
  ...(payload.notes !== undefined && fields.has('notes') && { notes: payload.notes })
});
const hasContent = (payload) => payload.notes !== undefined || payload.answers?.length > 0;

// Alegerea utilizatorului pentru fiecare câmp: choices = { 'answer:3': 'mine' | 'server' }.
// Întoarce ciornele care le înlocuiesc pe cele din coadă:
//  1. câmpurile păstrate de utilizator pornesc de la versiunea pe care tocmai a văzut-o;
//  2. restul își păstrează baseVersion. Dacă l-am ridica și lor, o modificare străină
//     pe un câmp despre care nu am întrebat încă ar fi suprascrisă fără avertisment.
// Trimiterea spre verificare nu se reia automat: inspectorul revede întâi rezultatul.
export function resolveDrafts(ops, choices, newId) {
  const { version, conflicts } = ops.find((op) => op.issue).issue.error.details;
  const asked = new Set(conflicts.map((c) => c.field));
  const kept = new Set([...asked].filter((field) => choices[field] === 'mine'));
  const drafts = ops.filter((op) => op.type === 'SAVE_DRAFT');
  const fresh = (op, payload, baseVersion) => ({
    operationId: newId(), type: 'SAVE_DRAFT', inspectionId: op.inspectionId, occurredAt: op.occurredAt, baseVersion, payload
  });
  const latest = drafts.reduce((merged, op) => mergeDraft(merged, op.payload), {});
  return [
    fresh(drafts.at(-1), only(latest, kept), version),
    ...drafts.map((op) => fresh(op, without(op.payload, asked), op.baseVersion))
  ].filter((op) => hasContent(op.payload));
}
