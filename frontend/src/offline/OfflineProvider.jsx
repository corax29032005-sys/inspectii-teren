import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { createApi } from '../api/client.js';
import { ErrorState, Loading } from '../components/ui.jsx';
import { getToken, markExpired } from '../session.js';
import { openLocalDb } from './db.js';
import { createEngine } from './engine.js';
import { createJournal } from './journal.js';

const POLL_MS = 60000; // inspecțiile asignate între timp apar fără reîncărcare
const EngineContext = createContext(null);

export function OfflineProvider({ userId, token, children }) {
  const [engine, setEngine] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let closed = false;
    let current = null;
    const channel = new BroadcastChannel(`inspectii-${userId}`); // celelalte taburi ale aceluiași cont
    (async () => {
      const { db, deviceId } = await openLocalDb(userId);
      if (closed) return db.close();
      current = createEngine({
        db,
        journal: createJournal(userId),
        api: createApi({ getToken, deviceId, onUnauthenticated: markExpired }),
        withLock: (work) => (navigator.locks ? navigator.locks.request(`inspectii-sync-${userId}`, work) : work()),
        onLocalChange: () => { if (!closed) channel.postMessage('changed'); }
      });
      channel.onmessage = () => current.refresh();
      await current.refresh();
      await current.recover();
      if (!closed) setEngine(current);
      // Fără asta, browserul poate șterge datele când rămâne fără spațiu.
      return navigator.storage?.persist?.();
    })().catch((error) => { console.error(error); if (!closed) setFailed(true); });
    return () => {
      closed = true;
      channel.close();
      current?.stop();
      setEngine(null);
    };
  }, [userId]);

  useEffect(() => {
    if (!engine) return undefined;
    const sync = () => engine.sync();
    const visible = () => { if (document.visibilityState === 'visible') engine.sync(); };
    engine.sync();
    const poll = setInterval(visible, POLL_MS);
    window.addEventListener('online', sync);
    window.addEventListener('offline', engine.goOffline);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(poll);
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', engine.goOffline);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [engine, token]); // un token nou înseamnă că putem trimite din nou

  if (failed) {
    return <main className="page"><ErrorState title="Nu putem salva pe acest dispozitiv"
      message="Browserul nu permite stocarea locală, de care depinde lucrul fără rețea. Ieși din modul privat sau eliberează spațiu, apoi reîncarcă pagina." /></main>;
  }
  if (!engine) return <main className="page"><Loading label="Se deschid datele de pe dispozitiv" /></main>;
  return <EngineContext value={engine}>{children}</EngineContext>;
}

export function useOffline() {
  const engine = useContext(EngineContext);
  const state = useSyncExternalStore(engine.subscribe, engine.getState);
  return { ...state, engine };
}
