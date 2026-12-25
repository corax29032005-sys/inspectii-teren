import '@fontsource-variable/public-sans/wght.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.jsx';

// Pe http, în afară de localhost, browserul nu oferă service worker, deci promisiunea „merge și fără rețea” ar fi falsă.
const NeedsHttps = () => (
  <main className="login">
    <h1>Inspecții de teren</h1>
    <p role="alert">Aplicația are nevoie de o adresă HTTPS ca să poată lucra fără rețea. Pe calculatorul pe care rulează serverul merge și http://localhost.</p>
  </main>
);

createRoot(document.getElementById('root')).render(
  <StrictMode>{window.isSecureContext ? <BrowserRouter><App /></BrowserRouter> : <NeedsHttps />}</StrictMode>
);

// Doar în build: în dezvoltare, un cache ar ascunde modificările din cod.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((error) => console.error('Service worker:', error));
}
