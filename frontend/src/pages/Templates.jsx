import { Link } from 'react-router';
import { Plus } from 'lucide-react';
import { api } from '../api/index.js';
import { EmptyState, ErrorState, FormError, Loading } from '../components/ui.jsx';
import { useAction, useApi } from '../hooks/useApi.js';
import { count } from '../labels.js';

export function Templates() {
  const { data, error, reload } = useApi(() => api.get('/templates'), []);
  const toggle = useAction(async ({ id, active }) => { await api.patch(`/templates/${id}`, { active: !active }); reload(); });
  return (
    <>
      <div className="heading"><h1>Șabloane</h1><Link className="button button-primary" to="/sabloane/nou"><Plus size={18} aria-hidden /> Șablon nou</Link></div>
      <FormError error={toggle.error} />
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {!data && !error && <Loading />}
      {data?.length === 0 && <EmptyState title="Nu există șabloane"><p>Un șablon este lista de întrebări pe care o completează inspectorul.</p></EmptyState>}
      {data?.length > 0 && (
        <table className="table"><thead><tr><th>Șablon</th><th>Întrebări</th><th>Stare</th><th><span className="sr-only">Acțiuni</span></th></tr></thead>
          <tbody>{data.map((t) => (
            <tr key={t.id}><td data-label="Șablon"><Link to={`/sabloane/${t.id}`}>{t.name}</Link><small>{t.description}</small></td>
              <td data-label="Întrebări">{count(t.items.length, 'întrebare', 'întrebări')}</td>
              <td data-label="Stare"><span className={`tag ${t.active ? 'tag-approved' : 'tag-cancelled'}`}>{t.active ? 'Activ' : 'Inactiv'}</span></td>
              <td className="cell-actions"><button type="button" className="link-button" disabled={toggle.busy} onClick={() => toggle.run(t)} aria-label={`${t.active ? 'Dezactivează' : 'Activează'} ${t.name}`}>{t.active ? 'Dezactivează' : 'Activează'}</button></td></tr>))}</tbody></table>
      )}
    </>
  );
}
