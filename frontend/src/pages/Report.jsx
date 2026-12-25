import { Link, useSearchParams } from 'react-router';
import { api } from '../api/index.js';
import { EmptyState, ErrorState, Loading } from '../components/ui.jsx';
import { useApi } from '../hooks/useApi.js';
import { DELIVERY, STATUS } from '../labels.js';

export function Report() {
  const [params, setParams] = useSearchParams();
  const query = String(new URLSearchParams([...params].filter(([k, v]) => ['from', 'to'].includes(k) && v)));
  const { data, error, loading, reload } = useApi(() => api.get(`/reports/summary?${query}`), [query]);
  const update = (name, value) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(name, value); else next.delete(name);
    return next;
  });
  return (
    <>
      <h1>Raport central</h1>
      <div className="filters filters-dates">
        <label><span>Termen de la</span><input type="date" value={params.get('from') ?? ''} onChange={(e) => update('from', e.target.value)} /></label>
        <label><span>până la</span><input type="date" value={params.get('to') ?? ''} onChange={(e) => update('to', e.target.value)} /></label>
      </div>
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data?.total === 0 && <EmptyState title="Nicio inspecție în perioada aleasă" />}
      {data?.total > 0 && (
        <div className={loading ? 'is-loading' : ''}>
          <p className="summary"><strong>{data.total}</strong> inspecții în total, din care <strong className={data.overdue ? 'late' : ''}>{data.overdue}</strong> cu termenul depășit.</p>
          <div className="columns columns-even">
            <Counts title="După stare" labels={STATUS} values={data.byStatus} link={(s) => `/?status=${s}`} />
            <Counts title="Livrări către registrul extern" labels={DELIVERY} values={data.deliveries} />
          </div>
          <Breakdown title="După inspector" name="Inspector" rows={data.byInspector.map((r) => ({ ...r, ...r.inspector }))} link={(id) => `/?inspectorId=${id}`} />
          <Breakdown title="După șablon" name="Șablon" rows={data.byTemplate.map((r) => ({ ...r, ...r.template }))} link={(id) => `/?templateId=${id}`} />
        </div>
      )}
    </>
  );
}

const Counts = ({ title, labels, values, link }) => (
  <section><h2>{title}</h2><table className="table table-plain"><tbody>{Object.entries(labels).map(([key, label]) => (
    <tr key={key}><th scope="row">{link && values[key] ? <Link to={link(key)}>{label}</Link> : label}</th><td className="num">{values[key] ?? 0}</td></tr>))}</tbody></table></section>
);

const Breakdown = ({ title, name, rows, link }) => (
  <section><h2>{title}</h2><table className="table"><thead><tr><th>{name}</th><th className="num">Total</th><th className="num">Aprobate</th><th className="num">Scor mediu</th><th className="num">Probleme critice</th></tr></thead>
    <tbody>{rows.map((r) => (
      <tr key={r.id}><td data-label={name}><Link to={link(r.id)}>{r.name}</Link></td><td className="num" data-label="Total">{r.total}</td><td className="num" data-label="Aprobate">{r.approved}</td>
        <td className="num" data-label="Scor mediu">{r.averageScore == null ? '–' : `${r.averageScore.toLocaleString('ro-RO')}%`}</td><td className="num" data-label="Probleme critice">{r.criticalIssues}</td></tr>))}</tbody></table></section>
);
