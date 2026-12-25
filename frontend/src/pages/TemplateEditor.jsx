import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/index.js';
import { ErrorState, Field, FormError, Loading } from '../components/ui.jsx';
import { parseNumber } from '../components/DraftField.jsx';
import { useAction, useApi } from '../hooks/useApi.js';
import { ITEM_TYPE } from '../labels.js';

let keys = 0;
const blank = () => ({ key: ++keys, text: '', type: 'BOOLEAN', required: true, critical: false, options: '', min: '', max: '' });
const toForm = (item) => ({ ...item, key: ++keys, options: item.options?.join('\n') ?? '', min: item.min ?? '', max: item.max ?? '' });
const limit = (text) => {
  const { value, error } = parseNumber(String(text));
  if (error) throw new Error(`Limita „${text}” nu este un număr.`);
  return value;
};
const toApi = ({ text, type, required, critical, options, min, max }) => ({
  text, type, required, critical,
  ...(type === 'CHOICE' && { options: options.split('\n').map((o) => o.trim()).filter(Boolean) }),
  ...(type === 'NUMBER' && { min: limit(min), max: limit(max) })
});

export function TemplateEditor() {
  const { id } = useParams();
  const isNew = id === 'nou';
  const { data, error, reload } = useApi(async () => (isNew ? { name: '', description: '', items: [] } : api.get(`/templates/${id}`)), [id]);
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return <Loading />;
  return <Editor key={id} id={isNew ? null : id} template={data} />;
}

function Editor({ id, template }) {
  const navigate = useNavigate();
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description ?? '');
  const [items, setItems] = useState(() => (template.items.length ? template.items.map(toForm) : [blank()]));
  const patch = (key, change) => setItems(items.map((item) => (item.key === key ? { ...item, ...change } : item)));
  const move = (index, by) => {
    const next = [...items];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setItems(next);
  };
  const save = useAction(async (asNew) => {
    const body = { name, description, items: items.map(toApi) };
    if (id && !asNew) await api.put(`/templates/${id}`, body); else await api.post('/templates', body);
    navigate('/sabloane');
  });
  const inUse = save.error?.code === 'TEMPLATE_IN_USE';
  return (
    <>
      <h1>{id ? 'Editează șablonul' : 'Șablon nou'}</h1>
      <form className="form form-wide" onSubmit={(e) => { e.preventDefault(); save.run(false); }}>
        <Field label="Nume">{(p) => <input {...p} required maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Descriere (opțional)">{(p) => <input {...p} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
        <ol className="editor-items">
          {items.map((item, index) => (
            <li key={item.key}>
              <fieldset><legend>Întrebarea {index + 1}</legend>
                <Field label="Text">{(p) => <input {...p} required maxLength={250} value={item.text} onChange={(e) => patch(item.key, { text: e.target.value })} />}</Field>
                <Field label="Tip de răspuns">{(p) => <select {...p} value={item.type} onChange={(e) => patch(item.key, { type: e.target.value })}>
                  {Object.entries(ITEM_TYPE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</Field>
                {item.type === 'CHOICE' && <Field label="Opțiuni" hint="Câte una pe rând, cel puțin două.">{(p) => <textarea {...p} rows={3} required value={item.options} onChange={(e) => patch(item.key, { options: e.target.value })} />}</Field>}
                {item.type === 'NUMBER' && <div className="pair">
                  <Field label="Minim admis">{(p) => <input {...p} inputMode="decimal" value={item.min} onChange={(e) => patch(item.key, { min: e.target.value })} />}</Field>
                  <Field label="Maxim admis">{(p) => <input {...p} inputMode="decimal" value={item.max} onChange={(e) => patch(item.key, { max: e.target.value })} />}</Field></div>}
                <div className="checks">
                  <label><input type="checkbox" checked={item.required} onChange={(e) => patch(item.key, { required: e.target.checked })} /> Obligatorie</label>
                  <label><input type="checkbox" checked={item.critical} onChange={(e) => patch(item.key, { critical: e.target.checked })} /> Critică</label>
                  <div className="item-tools">
                    <button type="button" className="icon-button" aria-label={`Mută mai sus întrebarea ${index + 1}`} disabled={!index} onClick={() => move(index, -1)}><ArrowUp size={18} /></button>
                    <button type="button" className="icon-button" aria-label={`Mută mai jos întrebarea ${index + 1}`} disabled={index === items.length - 1} onClick={() => move(index, 1)}><ArrowDown size={18} /></button>
                    <button type="button" className="icon-button" aria-label={`Șterge întrebarea ${index + 1}`} disabled={items.length === 1} onClick={() => setItems(items.filter((i) => i.key !== item.key))}><Trash2 size={18} /></button>
                  </div>
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
        <button type="button" className="button" onClick={() => setItems([...items, blank()])}><Plus size={18} aria-hidden /> Adaugă întrebare</button>
        {inUse ? (
          <div className="notice notice-bad" role="alert"><p>Șablonul este folosit de inspecții existente, deci nu se mai poate modifica. Poți salva varianta aceasta separat și o dezactivezi pe cea veche din listă.</p>
            <button type="button" className="button button-primary" disabled={save.busy} onClick={() => save.run(true)}>Salvează ca șablon nou</button></div>
        ) : <FormError error={save.error} />}
        <div className="actions"><button className="button button-primary" disabled={save.busy}>Salvează șablonul</button><Link className="button" to="/sabloane">Renunță</Link></div>
      </form>
    </>
  );
}
