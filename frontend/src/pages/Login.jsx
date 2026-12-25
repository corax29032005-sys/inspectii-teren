import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/index.js';
import { Field, FormError } from '../components/ui.jsx';
import { useAction } from '../hooks/useApi.js';
import { setSession } from '../session.js';

export function Login({ email = '', back = false }) {
  const [form, setForm] = useState({ email, password: '' });
  const change = (event) => setForm({ ...form, [event.target.name]: event.target.value });
  const login = useAction(async () => setSession(await api.post('/auth/login', form)));
  return (
    <main className="login">
      <h1>Inspecții de teren</h1>
      <p>{back ? 'Intră din nou în cont ca să trimitem modificările de pe dispozitiv.' : 'Completezi fișele pe teren, cu sau fără rețea.'}</p>
      <form onSubmit={(e) => { e.preventDefault(); login.run(); }}>
        <Field label="E-mail">{(p) => <input {...p} name="email" type="email" autoComplete="username" required value={form.email} onChange={change} />}</Field>
        <Field label="Parolă">{(p) => <input {...p} name="password" type="password" autoComplete="current-password" required value={form.password} onChange={change} />}</Field>
        <FormError error={login.error} />
        <button className="button button-primary" disabled={login.busy}>{login.busy ? 'Se verifică…' : 'Intră în cont'}</button>
        {back && <Link to="/">Continuă fără rețea</Link>}
      </form>
    </main>
  );
}
