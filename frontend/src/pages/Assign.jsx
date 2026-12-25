import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/index.js';
import { ErrorState, Field, FormError, Loading } from '../components/ui.jsx';
import { useAction, useApi } from '../hooks/useApi.js';

export function Assign() {
  const navigate = useNavigate();
  const { data, error, reload } = useApi(async () => {
    const [sites, templates, users] = await Promise.all([api.get('/sites'), api.get('/templates'), api.get('/users')]);
    return { sites, templates: templates.filter((t) => t.active), inspectors: users.filter((u) => u.role === 'INSPECTOR' && u.active) };
  }, []);
  // Identificatorul se alege o singură dată: dacă răspunsul se pierde și managerul apasă din nou, nu apar două inspecții.
  const [form, setForm] = useState(() => ({ id: crypto.randomUUID(), siteId: '', templateId: '', inspectorId: '', dueDate: '' }));
  const change = (event) => setForm({ ...form, [event.target.name]: event.target.value });
  const create = useAction(async () => {
    const saved = await api.post('/inspections', {
      id: form.id, siteId: Number(form.siteId), templateId: Number(form.templateId), inspectorId: Number(form.inspectorId), dueDate: form.dueDate || null
    });
    navigate(`/inspectii/${saved.id}`, { replace: true });
  });
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return <Loading />;
  const select = (name, label, rows, text) => (
    <Field label={label}>{(p) => <select {...p} name={name} required value={form[name]} onChange={change}><option value="">Alege</option>
      {rows.map((r) => <option key={r.id} value={r.id}>{text(r)}</option>)}</select>}</Field>
  );
  return (
    <>
      <h1>Asignează o inspecție</h1>
      <form className="form" onSubmit={(e) => { e.preventDefault(); create.run(); }}>
        {select('inspectorId', 'Inspector', data.inspectors, (r) => r.name)}
        {select('siteId', 'Locația', data.sites, (r) => `${r.name}, ${r.city}`)}
        {select('templateId', 'Șablon', data.templates, (r) => r.name)}
        <Field label="Termen (opțional)">{(p) => <input {...p} name="dueDate" type="date" value={form.dueDate} onChange={change} />}</Field>
        <FormError error={create.error} />
        <div className="actions"><button className="button button-primary" disabled={create.busy}>Asignează</button><Link className="button" to="/">Renunță</Link></div>
      </form>
    </>
  );
}
