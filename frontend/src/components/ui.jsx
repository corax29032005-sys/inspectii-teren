import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { STATUS, count, daysUntil, formatDate } from '../labels.js';

export const Loading = ({ label = 'Se încarcă' }) => <p className="loading" role="status">{label}…</p>;

export const ErrorState = ({ title = 'Nu am putut încărca datele', message, onRetry }) => (
  <div className="notice notice-bad" role="alert">
    <strong>{title}</strong>
    <p>{message}</p>
    {onRetry && <button type="button" className="button" onClick={onRetry}>Încearcă din nou</button>}
  </div>
);

export const EmptyState = ({ title, children }) => <div className="empty"><strong>{title}</strong>{children}</div>;

export const FormError = ({ error }) => error && (
  <div className="form-error" role="alert">
    <p>{error.message}</p>
    {Array.isArray(error.details) && <ul>{error.details.filter((d) => d.message).map((d) => <li key={`${d.path}${d.message}`}>{d.message}</li>)}</ul>}
  </div>
);

export const StatusTag = ({ status }) => <span className={`tag tag-${status.toLowerCase()}`}>{STATUS[status]}</span>;

export function DueDate({ day, open = true }) {
  if (!day) return <span className="muted">Fără termen</span>;
  const days = daysUntil(day);
  if (!open || days > 7) return <span>{formatDate(day)}</span>;
  if (days < 0) return <span className="late"><AlertTriangle size={15} aria-hidden /> Întârziată {count(-days, 'zi', 'zile')}</span>;
  return <span className="soon">{['Astăzi', 'Mâine'][days] ?? `În ${days} zile`}</span>;
}

export function Field({ label, hint, children }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(hint && { 'aria-describedby': `${id}-hint` }) })}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="dialog-body">
        <header><h2 id={id}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Închide" onClick={() => ref.current.close()}><X size={20} /></button></header>
        {children}
      </div>
    </dialog>
  );
}

export function Confirm({ title, children, action, danger, busy, onConfirm, onClose }) {
  return (
    <Dialog title={title} onClose={onClose}>
      {children}
      <div className="actions">
        <button type="button" className={`button ${danger ? 'button-danger' : 'button-primary'}`} disabled={busy} onClick={onConfirm}>{action}</button>
        <button type="button" className="button" onClick={onClose}>Înapoi</button>
      </div>
    </Dialog>
  );
}

// Fotografia cere autentificare, deci nu poate fi un simplu <img src="/api/...">.
export function Photo({ load, label, pending, onRemove }) {
  const [state, setState] = useState({ url: null, failed: false });
  const [open, setOpen] = useState(false);
  const loader = useRef(load);
  useEffect(() => {
    let url = null;
    let closed = false;
    loader.current().then((blob) => {
      if (closed) return;
      url = URL.createObjectURL(blob);
      setState({ url, failed: false });
    }, () => { if (!closed) setState({ url: null, failed: true }); });
    return () => { closed = true; if (url) URL.revokeObjectURL(url); };
  }, []);
  return (
    <figure className="photo">
      {state.url
        ? <button type="button" className="photo-open" onClick={() => setOpen(true)} aria-label={`Mărește: ${label}`}><img src={state.url} alt={label} /></button>
        : <div className="photo-missing">{state.failed ? 'Se vede doar cu rețea' : 'Se încarcă…'}</div>}
      {pending && <figcaption>Netrimisă</figcaption>}
      {onRemove && <button type="button" className="photo-remove" aria-label={`Șterge: ${label}`} onClick={onRemove}><X size={16} /></button>}
      {open && <Dialog title={label} onClose={() => setOpen(false)}><img className="photo-full" src={state.url} alt={label} /></Dialog>}
    </figure>
  );
}
