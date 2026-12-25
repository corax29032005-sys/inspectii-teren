import { useEffect, useRef, useState } from 'react';

const SAVE_AFTER_MS = 400;
const RETRY_AFTER_MS = 10000;

// Câmp de text care se salvează pe dispozitiv în timp ce scrii.
//  - cât are focus arată exact ce ai tastat, nu valoarea rescrisă din bază;
//  - reține versiunea de la începutul scrierii: dacă între timp vine altceva de pe server
//    pentru același câmp, serverul semnalează conflict în loc să suprascrie;
//  - dacă salvarea eșuează (onSave nu dă true), textul rămâne în câmp și se reîncearcă singur.
export function DraftField({ value, version, onSave, parse = (text) => ({ value: text }), multiline, ...props }) {
  const [text, setText] = useState(null);
  const [invalid, setInvalid] = useState(null);
  const work = useRef({ timer: null, text: null, version: null });
  const mounted = useRef(true);
  const save = useRef(onSave);
  useEffect(() => { save.current = onSave; });

  // Dă false dacă textul a rămas nesalvat.
  const flush = async () => {
    const { timer, text: unsaved, version: seen } = work.current;
    clearTimeout(timer);
    if (unsaved === null) return true;
    work.current.text = null;
    const parsed = parse(unsaved);
    setInvalid(parsed.error ?? null);
    if (parsed.error) { work.current.text = unsaved; return false; }
    const saved = await save.current(parsed.value, seen);
    if (!saved && mounted.current && work.current.text === null) {
      work.current.text = unsaved;
      work.current.timer = setTimeout(() => flushRef.current(), RETRY_AFTER_MS);
    }
    return Boolean(saved);
  };
  const flushRef = useRef(flush);
  useEffect(() => { flushRef.current = flush; });
  useEffect(() => {
    // Telefonul blocat sau aplicația închisă: salvăm imediat ce e în curs.
    mounted.current = true;
    const leave = () => { flushRef.current(); };
    document.addEventListener('visibilitychange', leave);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('pagehide', leave);
      mounted.current = false;
      leave();
    };
  }, []);

  const Tag = multiline ? 'textarea' : 'input';
  return (
    <>
      <Tag {...props} value={text ?? value} aria-invalid={invalid ? true : undefined}
        onChange={(event) => {
          setText(event.target.value);
          work.current.version ??= version;
          work.current.text = event.target.value;
          clearTimeout(work.current.timer);
          work.current.timer = setTimeout(() => flushRef.current(), SAVE_AFTER_MS);
        }}
        onBlur={async () => {
          if (!await flush()) return; // un text greșit sau nesalvat rămâne în câmp
          work.current.version = null;
          setText(null);
        }} />
      {invalid && <small className="late" role="alert">{invalid}</small>}
    </>
  );
}

export const parseNumber = (text) => {
  const clean = text.trim().replace(',', '.');
  if (!clean) return { value: null };
  const value = Number(clean);
  return Number.isFinite(value) ? { value } : { error: 'Scrie un număr, de exemplu 4,5.' };
};
