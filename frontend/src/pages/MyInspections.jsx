import { useState } from 'react';
import { Link } from 'react-router';
import { Plus } from 'lucide-react';
import { DueDate, EmptyState, Loading } from '../components/ui.jsx';
import { useOffline } from '../offline/OfflineProvider.jsx';

const GROUPS = [
  ['REJECTED', 'De refăcut'], ['IN_PROGRESS', 'În lucru'], ['ASSIGNED', 'De început'], ['SUBMITTED', 'Trimise, în verificare']
];
const byDue = (a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function MyInspections() {
  const { inspections, lastSyncAt, phase } = useOffline();
  const [query, setQuery] = useState('');
  const open = inspections.filter((i) => GROUPS.some(([status]) => status === i.status));
  const shown = open.filter((i) => plain(`${i.site?.name} ${i.site?.city} ${i.template?.name}`).includes(plain(query)));
  const empty = !open.length && (
    lastSyncAt ? <EmptyState title="Nu ai inspecții deschise"><p>Cele asignate de manager apar aici. Poți începe și una proprie.</p></EmptyState>
      : phase === 'syncing' ? <Loading label="Se descarcă inspecțiile" />
        : <EmptyState title="Inspecțiile nu sunt încă pe dispozitiv"><p>Conectează-te o dată la rețea ca să le descarci. După aceea poți lucra fără ea.</p></EmptyState>);
  return (
    <>
      <div className="heading"><h1>Inspecțiile mele</h1>
        <Link className="button button-primary" to="/inspectii/noua"><Plus size={18} aria-hidden /> Inspecție nouă</Link></div>
      {open.length > 8 && <input className="search" type="search" aria-label="Caută după locație sau șablon" placeholder="Caută locație sau șablon" value={query} onChange={(e) => setQuery(e.target.value)} />}
      {empty}
      {open.length > 0 && !shown.length && <EmptyState title={`Nimic pentru „${query}”`} />}
      {GROUPS.map(([status, title]) => {
        const rows = shown.filter((i) => i.status === status).sort(byDue);
        return rows.length > 0 && (
          <section key={status} className="group">
            <h2>{title} <span className="muted">{rows.length}</span></h2>
            <ul className="rows">
              {rows.map((i) => (
                <li key={i.id}><Link to={`/inspectii/${i.id}`}>
                  <span className="row-main"><strong>{i.site?.name}</strong><span>{i.template?.name}</span><span className="muted">{i.site?.address}, {i.site?.city}</span></span>
                  <span className="row-side"><DueDate day={i.dueDate} open={status !== 'SUBMITTED'} />
                    {i.issue ? <span className="tag tag-rejected">Cere o decizie</span> : i.pending > 0 && <span className="tag tag-pending">Pe dispozitiv</span>}</span>
                </Link></li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
