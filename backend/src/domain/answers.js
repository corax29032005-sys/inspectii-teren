// Reguli pure despre întrebările din checklist: fără bază de date, ușor de testat.
export const ITEM_TYPES = ['BOOLEAN', 'NUMBER', 'TEXT', 'CHOICE'];
const MAX_TEXT = 2000;

// Întoarce un mesaj de eroare sau null. Valoarea null înseamnă „răspuns șters”.
export function answerError(item, value) {
  if (value === null) return null;
  switch (item.type) {
    case 'BOOLEAN':
      return typeof value === 'boolean' ? null : 'Răspunsul trebuie să fie true sau false.';
    case 'NUMBER':
      return Number.isFinite(value) ? null : 'Răspunsul trebuie să fie un număr.';
    case 'TEXT':
      return typeof value === 'string' && value.length <= MAX_TEXT
        ? null : `Răspunsul trebuie să fie un text de cel mult ${MAX_TEXT} de caractere.`;
    case 'CHOICE':
      return item.options.includes(value) ? null : `Alege una dintre opțiuni: ${item.options.join(', ')}.`;
    default:
      return 'Tip de întrebare necunoscut.';
  }
}

const isEmpty = (value) => value == null || (typeof value === 'string' && value.trim() === '');

export function missingRequired(items, answers) {
  const byItem = new Map(answers.map((a) => [a.templateItemId, a.value]));
  return items.filter((item) => item.required && isEmpty(byItem.get(item.id)));
}

// true = conform, false = neconform, null = întrebarea nu se punctează.
// O valoare în afara limitelor min/max e o constatare validă, nu o eroare de introducere.
export function isCompliant(item, value) {
  if (isEmpty(value)) return null;
  if (item.type === 'BOOLEAN') return value;
  if (item.type === 'NUMBER' && (item.min != null || item.max != null)) {
    return (item.min == null || value >= item.min) && (item.max == null || value <= item.max);
  }
  return null;
}

export function evaluate(items, answers) {
  const byItem = new Map(answers.map((a) => [a.templateItemId, a.value]));
  const scored = items
    .map((item) => ({ item, ok: isCompliant(item, byItem.get(item.id)) }))
    .filter(({ ok }) => ok !== null);
  const passed = scored.filter(({ ok }) => ok).length;
  return {
    score: scored.length ? Math.round((passed / scored.length) * 100) : null,
    criticalIssues: scored.filter(({ item, ok }) => item.critical && !ok).length
  };
}
