# Inspecții de teren offline

Tema 7, pachetele **OFF** (offline și sincronizare) și **EXT** (integrare externă rezilientă).
Inspectorii completează fișe pe teren, cu sau fără rețea. Managerii asignează, verifică și urmăresc raportul central.

React + Vite, Express, Sequelize, SQLite. JavaScript cu module ES.

## Pornire

Ai nevoie de Node.js 22.12 sau mai nou.

```bash
npm run setup     # instalează, construiește interfața, creează backend/.env și baza cu 40 de inspecții
npm start
```

- Aplicația: http://localhost:3000
- Documentația API (Swagger): http://localhost:3000/api/docs
- Simulatorul registrului extern pornește odată cu serverul, pe portul 4001.

| Cont | Rol |
|---|---|
| `inspector1@exemplu.ro` ... `inspector5@exemplu.ro` | inspector |
| `manager1@exemplu.ro`, `manager2@exemplu.ro` | manager |

Parola tuturor: `Inspectii2026!` (date sintetice, doar pentru demonstrație).

## Demonstrație OFF în browser

1. Intră ca `inspector1` și așteaptă mesajul „Totul este trimis.”
2. Oprește serverul cu Ctrl+C. Pentru mod avion complet, bifează și *Offline* în DevTools → Network.
3. Creează o inspecție, răspunde la câteva întrebări, apoi reîncarcă pagina: totul este la loc.
4. Completează restul și apasă „Trimite spre verificare”.
5. Repornește serverul și debifează *Offline*. Inspecția pleacă singură, în cel mult 30 de secunde, o singură dată.

**Conflict:** deschide aceeași inspecție în două profiluri de browser, ambele ca `inspector1`. Pune unul offline, răspunde diferit la aceeași întrebare, apoi reconectează-l. Aplicația arată ambele variante și cere o alegere.

**Pe telefon:** browserul permite lucrul offline doar prin HTTPS sau `localhost`. Pe Android, cu telefonul legat prin USB, `adb reverse tcp:3000 tcp:3000` face ca `http://localhost:3000` să meargă direct pe telefon.

Pentru EXT, vezi [docs/packages/EXT.md](docs/packages/EXT.md).

## Comenzi

| Comandă | Ce face |
|---|---|
| `npm test` | testele de unitate și integrare, backend și frontend |
| `npm run coverage` | la fel, cu raport de acoperire |
| `npm run e2e` | construiește interfața și rulează testele în Chrome |
| `npm run demo` | demonstrația OFF și EXT la nivel de API, cu server și bază proprii |
| `npm run load` | testul de încărcare pe trei niveluri, circa un minut |
| `npm run seed -- --count=500` | **șterge baza** și o reface cu date sintetice |

Testele E2E folosesc Google Chrome instalat. Fără el: `npx playwright install chromium` în `frontend`, apoi `E2E_CHANNEL=chromium npm run e2e`.

Testul cu 10 minute reale offline, în `frontend`, după `npm run build`:

```bash
OFFLINE_MINUTES=10 npx playwright test -g "mod avion"
```

## Dezvoltare

Două terminale: `npm run dev:api` și `npm run dev:web`, apoi http://localhost:5173. Service worker-ul există doar în build, deci reîncărcarea fără rețea se încearcă pe portul 3000.

## Producție

1. `npm run build`, apoi `npm ci --omit=dev` în `backend`.
2. În `backend/.env`: `NODE_ENV=production`, un `JWT_SECRET` propriu și `REGISTRY_URL` către registrul real sau către simulatorul pornit separat (`npm run simulator` în `backend`).
3. `npm start`, în spatele unui proxy cu HTTPS. Fără HTTPS, aplicația refuză să pornească în browser, cu excepția adresei `localhost`.

În producție, simulatoarele încorporate sunt dezactivate automat.

## Structura

```
backend/    API-ul, baza de date, livrările externe și testele lor
frontend/
  src/offline/     coada, sincronizarea și conflictele (IndexedDB)
  src/sw.js        service worker: pagina se deschide fără rețea
  src/pages/       ecranele
  tests/           motorul offline, testat cu backendul real
  e2e/             fluxurile complete, în Chrome
docs/       cerințe, arhitectură, ADR, testare, capacitate, pachete, utilizarea AI
```

## Documentație

[Cerințe](docs/requirements.md) · [Arhitectură](docs/architecture.md) · [Testare](docs/testing.md) · [Capacitate](docs/capacity.md) · [Pachetul OFF](docs/packages/OFF.md) · [Pachetul EXT](docs/packages/EXT.md) · [Utilizarea AI](docs/ai-usage.md)

ADR: [0001 sincronizare](docs/adr/0001-off-sincronizare.md) · [0002 registru extern](docs/adr/0002-ext-registru.md) · [0003 offline în browser](docs/adr/0003-off-browser.md)
