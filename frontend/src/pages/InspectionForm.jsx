import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Camera, MessageSquarePlus } from 'lucide-react';
import { api } from '../api/index.js';
import { DraftField, parseNumber } from '../components/DraftField.jsx';
import { InspectionHeader, InspectionRead } from '../components/InspectionRead.jsx';
import { IssuePanel } from '../components/IssuePanel.jsx';
import { EmptyState, ErrorState, FormError, Loading, Photo } from '../components/ui.jsx';
import { useAction, useApi } from '../hooks/useApi.js';
import { count, isNonCompliant, limits } from '../labels.js';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { compressPhoto } from '../offline/image.js';
import { EDITABLE, missingRequired } from '../offline/operations.js';

const MAX_PHOTOS = 10;

export function InspectionForm() {
  const { id } = useParams();
  const { inspections, engine } = useOffline();
  const inspection = inspections.find((i) => i.id === id);
  if (!inspection) return <FromServer key={id} id={id} />;
  if (EDITABLE.includes(inspection.status) && !inspection.issue) return <Editor key={id} inspection={inspection} engine={engine} />;
  return (
    <>
      {inspection.issue && <IssuePanel key={inspection.issue.operationId} inspection={inspection} engine={engine} />}
      <InspectionHeader inspection={inspection} />
      {inspection.status === 'SUBMITTED' && <p className="notice">{inspection.pending
        ? 'Inspecția e gata pe dispozitiv și ajunge la manager la următoarea sincronizare.' : 'Inspecția a ajuns la manager. Nu mai poate fi modificată cât timp este verificată.'}</p>}
      <InspectionRead inspection={inspection} loadPhoto={(photoId) => engine.getPhoto(id, photoId)} />
    </>
  );
}

// Inspecțiile încheiate nu se mai țin pe dispozitiv; le citim de pe server.
function FromServer({ id }) {
  const { data, error, reload } = useApi(() => api.get(`/inspections/${id}`), [id]);
  if (error?.status === 404) return <EmptyState title="Inspecția nu există"><p>Poate a fost asignată altui inspector. <Link to="/">Înapoi la inspecții</Link></p></EmptyState>;
  if (error) return <ErrorState title="Inspecția nu este pe dispozitiv" message={error.message} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <InspectionHeader inspection={data}>{data.score != null && <div><dt>Scor</dt><dd>{data.score}%</dd></div>}</InspectionHeader>
      {data.reviewReason && <p className="notice"><strong>Motiv:</strong> {data.reviewReason}</p>}
      <InspectionRead inspection={data} loadPhoto={(photoId) => api.get(`/inspections/${id}/photos/${photoId}`)} />
    </>
  );
}

function Editor({ inspection, engine }) {
  const { id, template, answers, photos, notes, version } = inspection;
  const [showMissing, setShowMissing] = useState(false);
  const list = useRef(null);
  const saving = useRef(null);
  const missing = missingRequired(template.items, answers);
  const required = template.items.filter((i) => i.required).length;
  const save = useAction(async (changes, seen) => { saving.current = engine.saveDraft(id, changes, seen); await saving.current; return true; });
  const latest = () => engine.getState().inspections.find((i) => i.id === id);
  const submit = useAction(() => engine.submit(id));

  const answer = (item, patch, seen = version) => {
    // Citim răspunsul din motor, nu din randarea curentă: nota și valoarea se pot salva aproape simultan.
    const current = latest()?.answers.find((a) => a.itemId === item.id);
    return save.run({ answers: [{ itemId: item.id, value: current?.value ?? null, note: current?.note ?? '', ...patch }] }, seen);
  };
  const trySubmit = async () => {
    // Salvăm câmpul în care se scria și abia apoi verificăm ce lipsește.
    document.activeElement?.blur();
    try { await saving.current; } catch { return; } // mesajul e deja pe ecran; nu trimitem fără ultima modificare
    setShowMissing(true);
    const [gap] = missingRequired(template.items, latest().answers);
    if (gap) {
      const first = list.current.querySelector(`[data-item="${gap.id}"]`);
      first.scrollIntoView({ block: 'center' });
      first.querySelector('input, textarea')?.focus({ preventScroll: true });
    } else await submit.run();
  };
  const photoProps = { all: photos, id, engine };
  return (
    <>
      <InspectionHeader inspection={inspection} />
      {inspection.status === 'REJECTED' && inspection.reviewReason && <p className="notice notice-bad"><strong>Respinsă de manager:</strong> {inspection.reviewReason}</p>}
      <div className="sheet">
        <ol className="questions" ref={list}>
          {template.items.map((item) => (
            <Question key={item.id} item={item} version={version} answer={answers.find((a) => a.itemId === item.id)}
              missing={showMissing && missing.includes(item)} onAnswer={(patch, seen) => answer(item, patch, seen)}
              photos={<Photos {...photoProps} itemId={item.id} label={item.text} />} />
          ))}
        </ol>
        <section className="question">
          <label className="question-text" htmlFor="observatii">Observații generale</label>
          <DraftField id="observatii" multiline rows={4} maxLength={5000} value={notes} version={version} onSave={(text, seen) => save.run({ notes: text }, seen)} />
          <Photos {...photoProps} itemId={null} label="Fotografie generală" />
        </section>
      </div>
      <footer className="submit-bar">
        <FormError error={save.error ?? submit.error} />
        <p><strong>{required - missing.length} din {required}</strong> obligatorii
          <small>{save.error ? 'Ultima modificare nu este salvată' : inspection.pending ? 'Salvat pe dispozitiv' : inspection.version ? 'Salvat pe server' : ''}</small></p>
        <button type="button" className="button button-primary" disabled={submit.busy} onClick={trySubmit}>Trimite spre verificare</button>
      </footer>
      {showMissing && missing.length > 0 && <p className="sr-only" role="alert">Mai ai de completat {count(missing.length, 'întrebare obligatorie', 'întrebări obligatorii')}.</p>}
    </>
  );
}

function Question({ item, answer, version, missing, onAnswer, photos }) {
  const [noteOpen, setNoteOpen] = useState(false);
  // Alegerea se vede imediat; dacă salvarea pe dispozitiv eșuează, revine la ce este salvat.
  const [picked, setPicked] = useState(undefined);
  const value = picked !== undefined ? picked : answer?.value ?? null;
  const note = answer?.note ?? '';
  const bad = isNonCompliant(item, value);
  const choices = item.type === 'BOOLEAN' ? [[true, 'Da'], [false, 'Nu']] : item.options?.map((o) => [o, o]);
  const pick = async (next) => { setPicked(next); await onAnswer({ value: next }); setPicked(undefined); };
  const labelId = `intrebare-${item.id}`;
  const shared = { 'aria-labelledby': labelId, 'aria-describedby': `${labelId}-ajutor`, version, onSave: (next, seen) => onAnswer({ value: next }, seen) };
  return (
    <li className={`question ${missing ? 'question-missing' : ''}`} data-item={item.id}>
      <p className="question-text" id={labelId}>{item.text} {item.critical && <span className="critical">Critic</span>}{!item.required && <span className="muted"> opțional</span>}</p>
      {choices && (
        <div className={`choices ${item.type === 'BOOLEAN' ? 'choices-yes-no' : ''}`} role="radiogroup" aria-labelledby={labelId}>
          {choices.map(([option, label]) => (
            <label key={label} data-value={String(option)}><input type="radio" name={labelId} checked={value === option} onChange={() => pick(option)} /><span>{label}</span></label>
          ))}
        </div>
      )}
      {item.type === 'NUMBER' && <DraftField {...shared} className="number" inputMode="decimal" autoComplete="off" value={value === null ? '' : String(value).replace('.', ',')} parse={parseNumber} />}
      {item.type === 'TEXT' && <DraftField {...shared} multiline rows={3} maxLength={2000} value={value ?? ''} parse={(text) => ({ value: text || null })} />}
      <p className="help" id={`${labelId}-ajutor`}>
        {missing && <span className="late">Răspunde la această întrebare ca să poți trimite. </span>}
        {item.type === 'NUMBER' && limits(item) && <span className={bad ? 'late' : 'muted'}>{bad ? 'În afara limitei: ' : 'Limita: '}{limits(item)}.</span>}
      </p>
      {(noteOpen || note) && (
        <label className="note-field"><span>Notă</span>
          <DraftField multiline rows={2} maxLength={1000} value={note} version={version} autoFocus={noteOpen && !note} onSave={(text, seen) => onAnswer({ note: text }, seen)} /></label>
      )}
      <div className="question-tools">
        {!noteOpen && !note && <button type="button" className="link-button" onClick={() => setNoteOpen(true)}><MessageSquarePlus size={18} aria-hidden /> Notă</button>}
        {photos}
        {choices && value !== null && <button type="button" className="link-button" onClick={() => pick(null)}>Golește</button>}
      </div>
    </li>
  );
}

function Photos({ all, id, itemId, label, engine }) {
  const mine = all.filter((p) => (p.itemId ?? null) === itemId);
  const full = all.length >= MAX_PHOTOS;
  const add = useAction(async (file) => engine.addPhoto(id, { itemId, ...await compressPhoto(file) }));
  const remove = useAction((photoId) => engine.removePhoto(id, photoId));
  return (
    <>
      <label className={`link-button ${full || add.busy ? 'is-disabled' : ''}`}>
        <Camera size={18} aria-hidden /> {add.busy ? 'Se pregătește…' : full ? `Maximum ${MAX_PHOTOS} fotografii` : 'Fotografie'}
        <input type="file" accept="image/*" className="sr-only" disabled={full || add.busy} aria-label={`Adaugă fotografie: ${label}`}
          onChange={(event) => { const [file] = event.target.files; event.target.value = ''; if (file) add.run(file); }} />
      </label>
      <FormError error={add.error ?? remove.error} />
      {mine.length > 0 && <div className="photos">{mine.map((p, i) => (
        <Photo key={p.id} load={() => engine.getPhoto(id, p.id)} pending={p.pending} label={`${label}, fotografia ${i + 1}`} onRemove={() => remove.run(p.id)} />))}</div>}
    </>
  );
}
