import { useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../api/index.js';
import { Dialog, ErrorState, Field, FormError, Loading } from '../components/ui.jsx';
import { useAction, useApi } from '../hooks/useApi.js';
import { ROLE } from '../labels.js';

export function UsersPage({ currentId }) {
  const { data, error, reload } = useApi(() => api.get('/users'), []);
  const [adding, setAdding] = useState(false);
  const toggle = useAction(async ({ id, active }) => { await api.patch(`/users/${id}`, { active: !active }); reload(); });
  return (
    <>
      <div className="heading"><h1>Utilizatori</h1><button type="button" className="button button-primary" onClick={() => setAdding(true)}><Plus size={18} aria-hidden /> Cont nou</button></div>
      <FormError error={toggle.error} />
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <table className="table"><thead><tr><th>Nume</th><th>E-mail</th><th>Rol</th><th>Stare</th><th><span className="sr-only">Acțiuni</span></th></tr></thead>
          <tbody>{data.map((u) => (
            <tr key={u.id}><td data-label="Nume"><strong>{u.name}</strong></td><td data-label="E-mail">{u.email}</td><td data-label="Rol">{ROLE[u.role]}</td>
              <td data-label="Stare"><span className={`tag ${u.active ? 'tag-approved' : 'tag-cancelled'}`}>{u.active ? 'Activ' : 'Dezactivat'}</span></td>
              <td className="cell-actions">{u.id !== currentId && <button type="button" className="link-button" disabled={toggle.busy} aria-label={`${u.active ? 'Dezactivează' : 'Activează'} ${u.name}`} onClick={() => toggle.run(u)}>{u.active ? 'Dezactivează' : 'Activează'}</button>}</td></tr>))}</tbody></table>
      )}
      {adding && <UserDialog onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
    </>
  );
}

function UserDialog({ onClose, onDone }) {
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'INSPECTOR' });
  const change = (event) => setForm({ ...form, [event.target.name]: event.target.value });
  const save = useAction(async () => { await api.post('/users', form); onDone(); });
  return (
    <Dialog title="Cont nou" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.run(); }}>
        <Field label="Nume">{(p) => <input {...p} name="name" required maxLength={100} value={form.name} onChange={change} />}</Field>
        <Field label="E-mail">{(p) => <input {...p} name="email" type="email" autoComplete="off" required value={form.email} onChange={change} />}</Field>
        <Field label="Parolă inițială" hint="Cel puțin 10 caractere.">{(p) => <input {...p} name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={72} value={form.password} onChange={change} />}</Field>
        <Field label="Rol">{(p) => <select {...p} name="role" value={form.role} onChange={change}>{Object.entries(ROLE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</Field>
        <FormError error={save.error} />
        <div className="actions"><button className="button button-primary" disabled={save.busy}>Creează contul</button></div>
      </form>
    </Dialog>
  );
}
