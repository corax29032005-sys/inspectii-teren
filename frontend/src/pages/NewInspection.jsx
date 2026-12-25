import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { EmptyState, Field, FormError } from '../components/ui.jsx';
import { useAction } from '../hooks/useApi.js';
import { useOffline } from '../offline/OfflineProvider.jsx';

export function NewInspection() {
  const { templates, sites, engine } = useOffline();
  const navigate = useNavigate();
  const [form, setForm] = useState({ siteId: '', templateId: '', dueDate: '' });
  const change = (event) => setForm({ ...form, [event.target.name]: event.target.value });
  const create = useAction(async () => {
    const id = await engine.createInspection({ siteId: Number(form.siteId), templateId: Number(form.templateId), dueDate: form.dueDate || null });
    navigate(`/inspectii/${id}`, { replace: true });
  });
  if (!templates.length || !sites.length) {
    return <EmptyState title="Lipsesc șabloanele și locațiile"><p>Se descarcă la prima sincronizare cu rețea. <Link to="/">Înapoi la inspecții</Link></p></EmptyState>;
  }
  return (
    <>
      <h1>Inspecție nouă</h1>
      <form className="form" onSubmit={(e) => { e.preventDefault(); create.run(); }}>
        <Field label="Locația">{(p) => <select {...p} name="siteId" required value={form.siteId} onChange={change}><option value="">Alege locația</option>
          {sites.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.city}</option>)}</select>}</Field>
        <Field label="Ce verifici">{(p) => <select {...p} name="templateId" required value={form.templateId} onChange={change}><option value="">Alege șablonul</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}</Field>
        <Field label="Termen (opțional)">{(p) => <input {...p} name="dueDate" type="date" value={form.dueDate} onChange={change} />}</Field>
        <FormError error={create.error} />
        <div className="actions"><button className="button button-primary" disabled={create.busy}>Începe inspecția</button><Link className="button" to="/">Renunță</Link></div>
      </form>
    </>
  );
}
