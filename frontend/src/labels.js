export const STATUS = {
  ASSIGNED: 'De început', IN_PROGRESS: 'În lucru', SUBMITTED: 'Trimisă', APPROVED: 'Aprobată', REJECTED: 'De refăcut', CANCELLED: 'Anulată'
};
export const DELIVERY = { PENDING: 'În așteptare', SENDING: 'Se trimite', DELIVERED: 'Livrat', FAILED: 'Eșuat' };
export const DELIVERY_ERROR = {
  TIMEOUT: 'registrul nu a răspuns la timp', NETWORK: 'registrul nu a putut fi contactat', RATE_LIMITED: 'registrul a cerut o pauză',
  INTERRUPTED: 'serverul s-a oprit în timpul trimiterii'
};
export const EVENT = {
  CREATED: 'Creată', DRAFT_SAVED: 'Completată', SUBMITTED: 'Trimisă spre verificare', APPROVED: 'Aprobată', REJECTED: 'Respinsă',
  CANCELLED: 'Anulată', REASSIGNED: 'Asignare modificată', PHOTO_ADDED: 'Fotografie adăugată', PHOTO_REMOVED: 'Fotografie ștearsă'
};
export const OPERATION = {
  CREATE_INSPECTION: 'Inspecție nouă', SAVE_DRAFT: 'Răspunsuri și observații', ADD_PHOTO: 'Fotografie',
  REMOVE_PHOTO: 'Ștergerea unei fotografii', SUBMIT: 'Trimitere spre verificare'
};
export const ITEM_TYPE = { BOOLEAN: 'Da / Nu', NUMBER: 'Număr', TEXT: 'Text', CHOICE: 'Alegere din listă' };
export const ROLE = { INSPECTOR: 'Inspector', MANAGER: 'Manager' };

const dayMonth = new Intl.DateTimeFormat('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTime = new Intl.DateTimeFormat('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const formatDate = (day) => dayMonth.format(new Date(`${day}T12:00:00`));
const time = new Intl.DateTimeFormat('ro-RO', { hour: '2-digit', minute: '2-digit' });
export const formatDateTime = (value) => dateTime.format(new Date(value));
// „la 14:05” pentru azi, altfel „24 dec., 14:05”
export const formatMoment = (value) => (new Date(value).toDateString() === new Date().toDateString() ? `la ${time.format(new Date(value))}` : formatDateTime(value));

export const localToday = (now = new Date()) =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
export const daysUntil = (day) => Math.round((new Date(`${day}T12:00:00Z`) - new Date(`${localToday()}T12:00:00Z`)) / 86400000);

// „3 modificări”, „20 de modificări”
export const count = (n, one, many) => (n === 1 ? `o ${one}` : `${n} ${n % 100 >= 20 || (n % 100 === 0 && n) ? 'de ' : ''}${many}`);
export const capitalize = (text) => text[0].toUpperCase() + text.slice(1);

export const formatValue = (value) => {
  if (value === true) return 'Da';
  if (value === false) return 'Nu';
  if (value == null || value === '') return 'Fără răspuns';
  return typeof value === 'number' ? value.toLocaleString('ro-RO') : String(value);
};
export const limits = ({ min, max }) => {
  if (min != null && max != null) return `între ${formatValue(min)} și ${formatValue(max)}`;
  if (min != null) return `cel puțin ${formatValue(min)}`;
  return max != null ? `cel mult ${formatValue(max)}` : null;
};
// Aceeași regulă ca în backend (domain/answers.js); aici doar colorează răspunsul.
export const isNonCompliant = (item, value) => value === false
  || (typeof value === 'number' && ((item.min != null && value < item.min) || (item.max != null && value > item.max)));

export function fieldLabel(field, template) {
  const [kind, id] = field.split(':');
  if (kind === 'answer') return template.items.find((item) => item.id === Number(id))?.text ?? 'Un răspuns';
  return { notes: 'Observații generale', photo: 'O fotografie', status: 'Starea inspecției' }[kind] ?? 'Asignarea';
}
