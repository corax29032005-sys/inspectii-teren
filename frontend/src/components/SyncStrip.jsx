import { Link } from 'react-router';
import { CircleCheck, CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { capitalize, count, formatMoment } from '../labels.js';

// Mereu vizibilă: inspectorul trebuie să știe dacă munca lui e doar pe dispozitiv sau a ajuns la server.
export function SyncStrip() {
  const { phase, error, queue, inspections, lastSyncAt, engine } = useOffline();
  const issues = inspections.filter((i) => i.issue);
  const unsent = queue.length ? `Ai ${count(queue.length, 'modificare', 'modificări')} pe dispozitiv` : null;
  const syncButton = (label, disabled) => <button type="button" disabled={disabled} onClick={() => engine.sync()}>{label}</button>;

  const [tone, Icon, text, action] = (() => {
    if (phase === 'expired') {
      return ['warn', TriangleAlert, `Sesiunea a expirat. ${unsent ? `${unsent}; se trimit după autentificare.` : 'Poți citi în continuare ce ai pe dispozitiv.'}`,
        <Link to="/autentificare">Autentifică-te</Link>];
    }
    if (issues.length) {
      return ['bad', TriangleAlert, `${capitalize(count(issues.length, 'inspecție', 'inspecții'))} ${issues.length === 1 ? 'are' : 'au'} nevoie de decizia ta.`,
        <Link to={issues.length === 1 ? `/inspectii/${issues[0].id}` : '/sincronizare'}>Rezolvă</Link>];
    }
    if (phase === 'offline') {
      return ['warn', CloudOff, `Fără rețea. ${unsent ? `${unsent}; trimiterea se reia când revine.` : 'Poți lucra în continuare.'}`, syncButton('Verifică')];
    }
    if (phase === 'error') return ['bad', TriangleAlert, `${error} ${unsent ? `${unsent}.` : ''}`, syncButton('Reîncearcă')];
    if (phase === 'syncing') return ['', RefreshCw, unsent ? `${unsent}. Se trimite…` : 'Se sincronizează…', syncButton('Sincronizează', true)];
    if (unsent) return ['', RefreshCw, `${unsent}; trimiterea pornește automat.`, syncButton('Trimite acum')];
    return ['', CircleCheck, `Totul este trimis.${lastSyncAt ? ` Actualizat ${formatMoment(lastSyncAt)}.` : ''}`, syncButton('Sincronizează')];
  })();

  return (
    <div className={`strip ${tone && `strip-${tone}`}`} data-phase={phase}>
      <Icon size={18} aria-hidden className={phase === 'syncing' && !tone ? 'spin' : undefined} />
      <p role="status">{text}</p>
      {action}
    </div>
  );
}
