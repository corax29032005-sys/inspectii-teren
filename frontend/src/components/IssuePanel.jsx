import { useState } from 'react';
import { capitalize, fieldLabel, formatDateTime, formatValue } from '../labels.js';
import { useAction } from '../hooks/useApi.js';
import { Confirm, FormError } from './ui.jsx';

const show = (value) => (typeof value === 'object' && value !== null
  ? `${formatValue(value.value)}${value.note ? ` (notă: ${value.note})` : ''}` : value || 'Fără observații');

// Conflict pe aceleași câmpuri: utilizatorul alege pentru fiecare, nimic nu e ales din oficiu.
function FieldConflicts({ inspection, conflicts, engine }) {
  const [choices, setChoices] = useState({});
  const resolve = useAction(() => engine.resolveConflict(inspection.id, choices));
  // Varianta locală poate fi mai nouă decât cea refuzată, deci o citim din formular.
  const mine = (field) => {
    if (field === 'notes') return inspection.notes;
    return inspection.answers.find((a) => `answer:${a.itemId}` === field) ?? { value: null };
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); resolve.run(); }}>
      <p>Aceleași câmpuri au fost completate diferit și de pe alt dispozitiv. Alege ce rămâne.</p>
      {conflicts.map((c) => (
        <fieldset key={c.field} className="conflict">
          <legend>{fieldLabel(c.field, inspection.template)}</legend>
          {[['mine', 'De pe acest dispozitiv', mine(c.field)], ['server', `De pe server, ${formatDateTime(c.changedAt)}`, c.serverValue]].map(([choice, source, value]) => (
            <label key={choice}><input type="radio" name={c.field} value={choice} required checked={choices[c.field] === choice}
              onChange={() => setChoices({ ...choices, [c.field]: choice })} />
              <span><strong>{show(value)}</strong><small>{source}</small></span></label>
          ))}
        </fieldset>
      ))}
      <FormError error={resolve.error} />
      <button className="button button-primary" disabled={resolve.busy || conflicts.some((c) => !choices[c.field])}>Păstrează alegerile</button>
    </form>
  );
}

export function IssuePanel({ inspection, engine }) {
  const [confirming, setConfirming] = useState(false);
  const { type, issue: { status, error } } = inspection.issue;
  const conflicts = error.details?.conflicts;

  if (status === 'CONFLICT' && type === 'SAVE_DRAFT') {
    return <section className="notice notice-bad" aria-label="Conflict de sincronizare"><h2>Două variante pentru aceeași inspecție</h2>
      <FieldConflicts inspection={inspection} conflicts={conflicts} engine={engine} /></section>;
  }
  if (type === 'SUBMIT') {
    const changed = [...new Set((conflicts ?? []).map((c) => fieldLabel(c.field, inspection.template)))];
    return (
      <section className="notice notice-bad" aria-label="Trimitere oprită"><h2>Inspecția nu a fost trimisă</h2>
        <p>{changed.length ? 'S-a modificat și de pe alt dispozitiv, după ultima ta actualizare. Mai jos vezi varianta la zi. Schimbări:' : error.message}</p>
        {changed.length > 0 && <ul>{changed.map((label) => <li key={label}>{label}</li>)}</ul>}
        <button type="button" className="button button-primary" onClick={() => engine.discard(inspection.id)}>Verific și trimit din nou</button>
      </section>
    );
  }
  const photo = type === 'ADD_PHOTO' || type === 'REMOVE_PHOTO';
  return (
    <section className="notice notice-bad" aria-label="Operație refuzată">
      <h2>{photo ? 'Fotografia nu a fost acceptată' : 'Serverul nu a acceptat modificările'}</h2>
      <p>{error.message}</p>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={() => engine.retry(inspection.id)}>Încearcă din nou</button>
        <button type="button" className="button" onClick={() => (photo ? engine.discard(inspection.id) : setConfirming(true))}>
          {photo ? 'Renunță la fotografie' : 'Renunță la modificări'}</button>
      </div>
      {confirming && (
        <Confirm title="Renunți la modificări?" danger action="Șterge modificările" onClose={() => setConfirming(false)}
          onConfirm={() => { setConfirming(false); engine.discard(inspection.id); }}>
          <p>{capitalize('ce ai completat pe acest dispozitiv și nu a ajuns la server se șterge definitiv.')}</p>
        </Confirm>
      )}
    </section>
  );
}
