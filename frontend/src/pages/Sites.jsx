import { useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../api/index.js';
import { Confirm, Dialog, EmptyState, ErrorState, Field, FormError, Loading } from '../components/ui.jsx';
import { useAction, useApi } from '../hooks/useApi.js';

export function Sites() {
  const { data, error, reload } = useApi(() => api.get('/sites'), []);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const remove = useAction(async () => { await api.delete(`/sites/${removing.id}`); setRemoving(null); reload(); });
  return (
    <>
      <div className="heading"><h1>Locații</h1><button type="button" className="button button-primary" onClick={() => setEditing({ name: '', address: '', city: '' })}><Plus size={18} aria-hidden /> Locație nouă</button></div>
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {!data && !error && <Loading />}
      {data?.length === 0 && <EmptyState title="Nu există locații"><p>Adaugă locurile în care se fac inspecții.</p></EmptyState>}
      {data?.length > 0 && (
        <table className="table"><thead><tr><th>Locație</th><th>Adresă</th><th>Oraș</th><th><span className="sr-only">Acțiuni</span></th></tr></thead>
          <tbody>{data.map((s) => (
            <tr key={s.id}><td data-label="Locație"><strong>{s.name}</strong></td><td data-label="Adresă">{s.address}</td><td data-label="Oraș">{s.city}</td>
              <td className="cell-actions"><button type="button" className="link-button" aria-label={`Editează ${s.name}`} onClick={() => setEditing(s)}>Editează</button>
                <button type="button" className="link-button" aria-label={`Șterge ${s.name}`} onClick={() => { remove.clear(); setRemoving(s); }}>Șterge</button></td></tr>))}</tbody></table>
      )}
      {editing && <SiteDialog site={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
      {removing && <Confirm title={`Ștergi „${removing.name}”?`} action="Șterge locația" danger busy={remove.busy} onConfirm={remove.run} onClose={() => setRemoving(null)}>
        <p>O locație care are deja inspecții nu poate fi ștearsă.</p><FormError error={remove.error} /></Confirm>}
    </>
  );
}

function SiteDialog({ site, onClose, onDone }) {
  const [form, setForm] = useState({ name: site.name, address: site.address, city: site.city });
  const save = useAction(async () => { await (site.id ? api.put(`/sites/${site.id}`, form) : api.post('/sites', form)); onDone(); });
  const input = (name, label, max) => <Field label={label}>{(p) => <input {...p} required maxLength={max} value={form[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} />}</Field>;
  return (
    <Dialog title={site.id ? 'Editează locația' : 'Locație nouă'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.run(); }}>
        {input('name', 'Nume', 150)}{input('address', 'Adresă', 250)}{input('city', 'Oraș', 100)}
        <FormError error={save.error} />
        <div className="actions"><button className="button button-primary" disabled={save.busy}>Salvează locația</button></div>
      </form>
    </Dialog>
  );
}
