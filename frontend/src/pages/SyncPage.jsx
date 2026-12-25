import { Link } from 'react-router';
import { EmptyState } from '../components/ui.jsx';
import { OPERATION, formatDateTime } from '../labels.js';
import { useOffline } from '../offline/OfflineProvider.jsx';

export function SyncPage() {
  const { queue, inspections, lastSyncAt } = useOffline();
  const waiting = inspections.filter((i) => i.pending);
  return (
    <>
      <h1>Sincronizare</h1>
      <p className="muted">{lastSyncAt ? `Ultima actualizare de la server: ${formatDateTime(lastSyncAt)}.` : 'Dispozitivul nu a comunicat încă cu serverul.'}</p>
      {!waiting.length && <EmptyState title="Nimic de trimis"><p>Tot ce ai completat este pe server.</p></EmptyState>}
      {waiting.map((inspection) => (
        <section key={inspection.id} className="group">
          <h2><Link to={`/inspectii/${inspection.id}`}>{inspection.site?.name}</Link> <span className="muted">{inspection.template?.name}</span></h2>
          <ol className="queue">
            {queue.filter((op) => op.inspectionId === inspection.id).map((op) => (
              <li key={op.seq}><span>{OPERATION[op.type]}</span><time className="muted" dateTime={op.occurredAt}>{formatDateTime(op.occurredAt)}</time>
                {op.issue ? <span className="tag tag-rejected">Cere o decizie</span>
                  : inspection.issue ? <span className="tag tag-pending">Așteaptă decizia</span>
                    : <span className="tag tag-pending">{op.attempted ? 'Se retrimite' : 'Pe dispozitiv'}</span>}</li>
            ))}
          </ol>
        </section>
      ))}
    </>
  );
}
