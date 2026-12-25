import { useState } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { BarChart3, ClipboardList, FileText, History, MapPin, RefreshCw, Users } from 'lucide-react';
import { Layout } from './components/Layout.jsx';
import { SyncStrip } from './components/SyncStrip.jsx';
import { Confirm, EmptyState } from './components/ui.jsx';
import { count } from './labels.js';
import { OfflineProvider, useOffline } from './offline/OfflineProvider.jsx';
import { deleteLocalDb } from './offline/db.js';
import { setSession, useSession } from './session.js';
import { InspectionList } from './pages/InspectionList.jsx';
import { Login } from './pages/Login.jsx';
import { InspectionForm } from './pages/InspectionForm.jsx';
import { ManagerInspection } from './pages/ManagerInspection.jsx';
import { MyInspections } from './pages/MyInspections.jsx';
import { NewInspection } from './pages/NewInspection.jsx';
import { Assign } from './pages/Assign.jsx';
import { Report } from './pages/Report.jsx';
import { Sites } from './pages/Sites.jsx';
import { SyncPage } from './pages/SyncPage.jsx';
import { TemplateEditor } from './pages/TemplateEditor.jsx';
import { Templates } from './pages/Templates.jsx';
import { UsersPage } from './pages/UsersPage.jsx';

const NotFound = () => <EmptyState title="Pagina nu există"><p><Link to="/">Înapoi la inspecții</Link></p></EmptyState>;

function InspectorApp({ user }) {
  const { queue } = useOffline();
  const [leaving, setLeaving] = useState(false);
  const links = [
    { to: '/', label: 'Inspecții', icon: ClipboardList },
    { to: '/sincronizare', label: 'Sincronizare', icon: RefreshCw, badge: queue.length },
    { to: '/istoric', label: 'Istoric', icon: History }
  ];
  const logout = async () => {
    setSession(null);
    // Pe un telefon folosit de mai mulți oameni nu lăsăm date în urmă, dacă sunt deja pe server.
    if (!queue.length) await deleteLocalDb(user.id);
  };
  return (
    <>
      <Routes>
        <Route element={<Layout user={user} links={links} strip={<SyncStrip />} onLogout={() => (queue.length ? setLeaving(true) : logout())} />}>
          <Route index element={<MyInspections />} />
          <Route path="inspectii/noua" element={<NewInspection />} />
          <Route path="inspectii/:id" element={<InspectionForm />} />
          <Route path="sincronizare" element={<SyncPage />} />
          <Route path="istoric" element={<InspectionList title="Istoric" finished />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
      {leaving && (
        <Confirm title="Ai modificări netrimise" action="Ieși din cont" onConfirm={logout} onClose={() => setLeaving(false)}>
          <p>{count(queue.length, 'modificare este', 'modificări sunt')} doar pe acest dispozitiv. Rămân aici și se trimit când te autentifici din nou cu același cont.</p>
        </Confirm>
      )}
    </>
  );
}

const MANAGER_LINKS = [
  { to: '/', label: 'Inspecții', icon: ClipboardList }, { to: '/raport', label: 'Raport', icon: BarChart3 },
  { to: '/sabloane', label: 'Șabloane', icon: FileText }, { to: '/locatii', label: 'Locații', icon: MapPin },
  { to: '/utilizatori', label: 'Utilizatori', icon: Users }
];

const ManagerApp = ({ user }) => (
  <Routes>
    <Route element={<Layout user={user} links={MANAGER_LINKS} onLogout={() => setSession(null)} />}>
      <Route index element={<InspectionList title="Inspecții" />} />
      <Route path="inspectii/noua" element={<Assign />} />
      <Route path="inspectii/:id" element={<ManagerInspection />} />
      <Route path="raport" element={<Report />} />
      <Route path="sabloane" element={<Templates />} />
      <Route path="sabloane/:id" element={<TemplateEditor />} />
      <Route path="locatii" element={<Sites />} />
      <Route path="utilizatori" element={<UsersPage currentId={user.id} />} />
      <Route path="*" element={<NotFound />} />
    </Route>
  </Routes>
);

export function App() {
  const session = useSession();
  // Managerul lucrează doar online. Inspectorul rămâne la datele lui și cu sesiunea expirată.
  if (!session || (session.expired && session.user.role === 'MANAGER')) return <Login email={session?.user.email} />;
  if (session.user.role === 'MANAGER') return <ManagerApp user={session.user} />;
  return (
    <Routes>
      <Route path="/autentificare" element={session.expired ? <Login email={session.user.email} back /> : <Navigate to="/" replace />} />
      <Route path="*" element={<OfflineProvider userId={session.user.id} token={session.token}><InspectorApp user={session.user} /></OfflineProvider>} />
    </Routes>
  );
}
