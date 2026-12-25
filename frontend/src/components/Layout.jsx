import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { LogOut } from 'lucide-react';

export function Layout({ links, user, strip, onLogout }) {
  const { pathname } = useLocation();
  const [updated, setUpdated] = useState(false);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => {
    // Prima instalare nu e o actualizare: anunțăm doar dacă pagina avea deja un service worker.
    const worker = navigator.serviceWorker;
    if (!worker?.controller) return undefined;
    const show = () => setUpdated(true);
    worker.addEventListener('controllerchange', show);
    return () => worker.removeEventListener('controllerchange', show);
  }, []);
  return (
    <>
      <a className="skip" href="#continut">Sari la conținut</a>
      <header className="topbar">
        <span className="brand">Inspecții de teren</span>
        <nav className="nav" aria-label="Secțiuni">
          {links.map(({ to, label, icon: Icon, badge }) => (
            <NavLink key={to} to={to} end={to === '/'}
              className={({ isActive }) => (isActive || (to === '/' && pathname.startsWith('/inspectii')) ? 'active' : '')}><Icon size={20} aria-hidden /><span>{label}</span>
              {badge > 0 && <b className="badge" aria-label={`${badge} netrimise`}>{badge}</b>}</NavLink>
          ))}
        </nav>
        <div className="account"><span>{user.name}</span>
          <button type="button" className="icon-button" onClick={onLogout} aria-label="Ieși din cont" title="Ieși din cont"><LogOut size={20} /></button></div>
      </header>
      {strip}
      {updated && <div className="strip strip-info" role="status"><p>Aplicația a fost actualizată.</p>
        <button type="button" onClick={() => window.location.reload()}>Reîncarcă</button></div>}
      <main id="continut" className="page"><Outlet /></main>
    </>
  );
}
