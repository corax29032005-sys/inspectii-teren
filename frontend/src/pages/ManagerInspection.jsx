import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/index.js';
import { InspectionHeader, InspectionRead } from '../components/InspectionRead.jsx';
import { Dialog, EmptyState, ErrorState, Field, FormError, Loading } from '../components/ui.jsx';
import { useAction, useApi } from '../hooks/useApi.js';
import { DELIVERY, DELIVERY_ERROR, EVENT, count, fieldLabel, formatDateTime } from '../labels.js';

export function ManagerInspection() {
  const { id } = useParams();
  return <Detail key={id} id={id} />;
}

function Detail({ id }) {
  const { data, error, reload } = useApi(async () => {
    const [inspection, history] = await Promise.all([api.get(`/inspections/${id}`), api.get(`/inspections/${id}/history`)]);
    return { inspection, history };
  }, [id]);
  const [dialog, setDialog] = useState(null);
  const approve = useAction(async (baseVersion) => { await api.post(`/inspections/${id}/transitions`, { action: 'approve', baseVersion }); reload(); });

  if (error?.status === 404) return <EmptyState title="Inspecția nu există"><p><Link to="/">Înapoi la inspecții</Link></p></EmptyState>;
  if (error && !data) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return <Loading />;
  const { inspection, history } = data;
  const { status, version, template } = inspection;
  const done = () => { setDialog(null); reload(); };
  return (
    <>
      <InspectionHeader inspection={inspection}>
        <div><dt>Inspector</dt><dd>{inspection.inspector.name}</dd></div>
        {inspection.score != null && <div><dt>Scor</dt><dd>{inspection.score}%{inspection.criticalIssues > 0 && <span className="late"> {count(inspection.criticalIssues, 'problemă critică', 'probleme critice')}</span>}</dd></div>}
      </InspectionHeader>
      {inspection.reviewReason && <p className="notice"><strong>Motiv:</strong> {inspection.reviewReason}</p>}
      <div className="actions">
        {status === 'SUBMITTED' && <button type="button" className="button button-primary" disabled={approve.busy} onClick={() => approve.run(version)}>Aprobă</button>}
        {status === 'SUBMITTED' && <button type="button" className="button" onClick={() => setDialog('reject')}>Respinge</button>}
        {status === 'ASSIGNED' && <button type="button" className="button" onClick={() => setDialog('assign')}>Schimbă asignarea</button>}
        {['ASSIGNED', 'IN_PROGRESS', 'REJECTED'].includes(status) && <button type="button" className="button" onClick={() => setDialog('cancel')}>Anulează inspecția</button>}
      </div>
      <Stale error={approve.error} reload={() => { approve.clear(); reload(); }} />
      <div className="columns">
        <InspectionRead inspection={inspection} loadPhoto={(photoId) => api.get(`/inspections/${id}/photos/${photoId}`)} />
        <aside>
          {status === 'APPROVED' && <Delivery id={id} />}
          <h2>Istoric</h2>
          <ol className="timeline">{[...history].reverse().map((event) => (
            <li key={event.version}><strong>{EVENT[event.type]}</strong><small>{event.actor.name}, {formatDateTime(event.occurredAt ?? event.createdAt)}</small>
              {event.type === 'DRAFT_SAVED' && <small>{event.fields.map((f) => fieldLabel(f, template)).join('; ')}</small>}
              {event.details?.reason && <small>{event.details.reason}</small>}</li>))}</ol>
        </aside>
      </div>
      {(dialog === 'reject' || dialog === 'cancel') && <Reason id={id} version={version} action={dialog} onDone={done} onClose={() => setDialog(null)} />}
      {dialog === 'assign' && <Reassign inspection={inspection} onDone={done} onClose={() => setDialog(null)} />}
    </>
  );
}

// Inspecția s-a schimbat cât era deschisă: managerul trebuie să vadă varianta nouă înainte să decidă.
const Stale = ({ error, reload }) => (['VERSION_CONFLICT', 'INVALID_STATE'].includes(error?.code)
  ? <div className="notice notice-bad" role="alert"><p>{error.message}</p><button type="button" className="button" onClick={reload}>Arată varianta la zi</button></div>
  : <FormError error={error} />);

function Reason({ id, version, action, onDone, onClose }) {
  const [reason, setReason] = useState('');
  const send = useAction(async () => { await api.post(`/inspections/${id}/transitions`, { action, baseVersion: version, reason }); onDone(); });
  const reject = action === 'reject';
  return (
    <Dialog title={reject ? 'Respinge inspecția' : 'Anulează inspecția'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); send.run(); }}>
        <Field label={reject ? 'Ce trebuie corectat' : 'Motivul anulării'} hint={reject ? 'Inspectorul vede acest text și poate retrimite.' : 'O inspecție anulată nu mai poate fi redeschisă.'}>
          {(p) => <textarea {...p} rows={4} required maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        <Stale error={send.error} reload={onDone} />
        <div className="actions"><button className={`button ${reject ? 'button-primary' : 'button-danger'}`} disabled={send.busy}>{reject ? 'Respinge' : 'Anulează inspecția'}</button></div>
      </form>
    </Dialog>
  );
}

function Reassign({ inspection, onDone, onClose }) {
  const { data, error } = useApi(async () => (await api.get('/users')).filter((u) => u.role === 'INSPECTOR' && u.active), []);
  const [form, setForm] = useState({ inspectorId: String(inspection.inspectorId), dueDate: inspection.dueDate ?? '' });
  const send = useAction(async () => {
    await api.patch(`/inspections/${inspection.id}/assignment`, { baseVersion: inspection.version, inspectorId: Number(form.inspectorId), dueDate: form.dueDate || null });
    onDone();
  });
  return (
    <Dialog title="Schimbă asignarea" onClose={onClose}>
      {!data && !error && <Loading />}
      <FormError error={error} />
      {data && (
        <form onSubmit={(e) => { e.preventDefault(); send.run(); }}>
          <Field label="Inspector">{(p) => <select {...p} value={form.inspectorId} onChange={(e) => setForm({ ...form, inspectorId: e.target.value })}>
            {data.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>}</Field>
          <Field label="Termen">{(p) => <input {...p} type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />}</Field>
          <Stale error={send.error} reload={onDone} />
          <div className="actions"><button className="button button-primary" disabled={send.busy}>Salvează</button></div>
        </form>
      )}
    </Dialog>
  );
}

function Delivery({ id }) {
  const { data, error, reload } = useApi(() => api.get(`/inspections/${id}/delivery`), [id]);
  const retry = useAction(async () => { await api.post(`/inspections/${id}/delivery/retries`); reload(); });
  const active = data && ['PENDING', 'SENDING'].includes(data.status);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(reload, 1500);
    return () => clearTimeout(timer);
  }, [active, data]);
  return (
    <section className="delivery"><h2>Registrul extern</h2>
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <div role="status">
          <p><span className={`tag tag-delivery-${data.status.toLowerCase()}`}>{DELIVERY[data.status]}</span> {data.externalReference && <code>{data.externalReference}</code>}</p>
          <p className="muted">{capitalizeAttempts(data.attempts)}{data.lastError && `; ultima problemă: ${DELIVERY_ERROR[data.lastError] ?? `răspuns neașteptat (${data.lastError})`}`}.</p>
        </div>
      )}
      {data?.status === 'FAILED' && <button type="button" className="button" disabled={retry.busy} onClick={() => retry.run()}>Trimite din nou</button>}
      <FormError error={retry.error} />
    </section>
  );
}
const capitalizeAttempts = (n) => (n === 0 ? 'Nicio încercare încă' : n === 1 ? 'O încercare' : `${n} încercări`);
