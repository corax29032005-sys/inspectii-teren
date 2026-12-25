import { Link, useSearchParams } from 'react-router';
import { Plus } from 'lucide-react';
import { api } from '../api/index.js';
import { DueDate, EmptyState, ErrorState, Loading, StatusTag } from '../components/ui.jsx';
import { useApi } from '../hooks/useApi.js';
import { STATUS, count } from '../labels.js';

const PAGE = 20;
const SORT = {
  dueDate: 'Termen, cele mai apropiate', '-dueDate': 'Termen, cele mai îndepărtate', '-updatedAt': 'Modificate recent',
  '-score': 'Scor, descrescător', score: 'Scor, crescător'
};

// Lista de pe server. Filtrele stau în adresă: se pot salva, trimite și rezistă la „înapoi”.
export function InspectionList({ title, finished = false }) {
  const [params, setParams] = useSearchParams();
  const statuses = finished ? ['APPROVED', 'CANCELLED'] : Object.keys(STATUS);
  const get = (name) => params.get(name) ?? '';
  const page = Math.max(1, Number(get('pagina')) || 1);
  const sort = SORT[get('sort')] ? get('sort') : finished ? '-updatedAt' : 'dueDate';
  const filters = ['q', 'inspectorId', 'templateId', 'siteId'].filter((name) => get(name));

  const query = new URLSearchParams({ sort, limit: PAGE, offset: (page - 1) * PAGE });
  if (get('status') || finished) query.set('status', get('status') || statuses.join(','));
  for (const name of filters) query.set(name, get(name));

  const list = useApi(() => api.get(`/inspections?${query}`), [String(query)]);
  const catalog = useApi(async () => {
    const [templates, sites, users] = await Promise.all([api.get('/templates'), api.get('/sites'), finished ? [] : api.get('/users')]);
    return { templates, sites, users: users.filter((u) => u.role === 'INSPECTOR') };
  }, [finished]);

  const update = (name, value) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(name, value); else next.delete(name);
    if (name !== 'pagina') next.delete('pagina');
    return next;
  }, { replace: name === 'q' });
  const select = (name, label, options, all) => (
    <label><span>{label}</span><select value={get(name)} onChange={(e) => update(name, e.target.value)}>{all && <option value="">{all}</option>}
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
  );
  const names = (rows) => (rows ?? []).map((r) => [r.id, r.name]);
  const { data, error, loading } = list;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <>
      <div className="heading"><h1>{title}</h1>
        {!finished && <Link className="button button-primary" to="/inspectii/noua"><Plus size={18} aria-hidden /> Asignează</Link>}</div>
      <div className="filters" role="search">
        <label><span>Locație</span><input type="search" placeholder="Caută după nume" value={get('q')} onChange={(e) => update('q', e.target.value)} /></label>
        {select('status', 'Stare', statuses.map((s) => [s, STATUS[s]]), 'Toate')}
        {!finished && select('inspectorId', 'Inspector', names(catalog.data?.users), 'Toți')}
        {select('templateId', 'Șablon', names(catalog.data?.templates), 'Toate')}
        <label><span>Ordine</span><select value={sort} onChange={(e) => update('sort', e.target.value)}>
          {Object.entries(SORT).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
      </div>
      {error && <ErrorState message={error.message} onRetry={list.reload} />}
      {!data && loading && <Loading />}
      {data && !data.total && !error && (
        <EmptyState title={filters.length || get('status') ? 'Nicio inspecție nu corespunde filtrelor' : finished ? 'Nu ai inspecții încheiate' : 'Nu există inspecții'}>
          {(filters.length > 0 || get('status')) && <p><button type="button" className="link-button" onClick={() => setParams({})}>Șterge filtrele</button></p>}
        </EmptyState>
      )}
      {data?.total > 0 && (
        <>
          <table className={`table ${loading ? 'is-loading' : ''}`} aria-busy={loading}>
            <thead><tr><th>Locație</th><th>Șablon</th>{!finished && <th>Inspector</th>}<th>Termen</th><th>Stare</th><th className="num">Scor</th></tr></thead>
            <tbody>{data.items.map((i) => (
              <tr key={i.id}>
                <td data-label="Locație"><Link to={`/inspectii/${i.id}`}>{i.site.name}</Link><small>{i.site.city}</small></td>
                <td data-label="Șablon">{i.template.name}</td>
                {!finished && <td data-label="Inspector">{i.inspector.name}</td>}
                <td data-label="Termen"><DueDate day={i.dueDate} open={['ASSIGNED', 'IN_PROGRESS', 'REJECTED'].includes(i.status)} /></td>
                <td data-label="Stare"><StatusTag status={i.status} /></td>
                <td data-label="Scor" className="num">{i.score == null ? '–' : `${i.score}%`}</td>
              </tr>))}</tbody>
          </table>
          <nav className="pager" aria-label="Pagini">
            <button type="button" className="button" disabled={page <= 1} onClick={() => update('pagina', String(page - 1))}>Înapoi</button>
            <span>Pagina {page} din {pages}, {count(data.total, 'inspecție', 'inspecții')}</span>
            <button type="button" className="button" disabled={page >= pages} onClick={() => update('pagina', String(page + 1))}>Înainte</button>
          </nav>
        </>
      )}
    </>
  );
}
