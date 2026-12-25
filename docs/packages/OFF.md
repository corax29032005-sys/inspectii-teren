# Pachetul OFF: offline și sincronizare

Contractul dintre client și server, apoi felul în care îl respectă aplicația din browser. Implementări: `frontend/src/offline/` (aplicația) și `backend/scripts/offline-client.js` (client de referință, folosit în teste și demo).

## Pași

1. La prima pornire generează un `deviceId` (UUID), păstrează-l și trimite-l mereu în `X-Device-Id`.
2. Online: `GET /api/sync/snapshot` și salvează răspunsul local.
3. Fiecare acțiune modifică starea locală și adaugă o operație în coadă. Ambele se scriu în IndexedDB **înainte** de orice cerere.
4. La revenirea rețelei: `POST /api/sync` cu cel mult 50 de operații, în ordine.
5. Dacă cererea eșuează sau nu primești răspuns, păstrează coada și retrimite-o cu **aceleași** `operationId`.

```json
{
  "operations": [
    { "operationId": "uuid-1", "type": "CREATE_INSPECTION", "inspectionId": "uuid-x",
      "payload": { "templateId": 1, "siteId": 2 } },
    { "operationId": "uuid-2", "type": "SAVE_DRAFT", "inspectionId": "uuid-x", "baseVersion": 0,
      "payload": { "answers": [{ "itemId": 1, "value": true }], "notes": "text" } },
    { "operationId": "uuid-3", "type": "SUBMIT", "inspectionId": "uuid-x", "baseVersion": 0 }
  ]
}
```

`baseVersion` este ultima versiune **primită de la server**, 0 dacă inspecția nu a ajuns încă acolo. Nu o crește local.

## Rezultate

| Stare | Ce face clientul |
|---|---|
| `APPLIED` | scoate operația din coadă, chiar dacă `duplicate` este `true` |
| `CONFLICT` | arată `error.details.conflicts` (`value` = varianta locală, `serverValue` = cea de pe server) și cere o alegere |
| `REJECTED` | arată mesajul; retrimiterea identică va da același rezultat |
| `SKIPPED` | păstrează operația; depinde de una eșuată mai sus |

După alegerea utilizatorului:

- Câmpurile despre care a fost întrebat pleacă într-o operație **nouă**, cu alt `operationId` și `baseVersion` egal cu `error.details.version`.
- Ciornele rămase pentru acea inspecție **își păstrează** `baseVersion` și pierd doar câmpurile deja hotărâte. Dacă li s-ar ridica versiunea, serverul ar crede că utilizatorul a văzut și celelalte modificări străine și le-ar suprascrie fără să întrebe.
- `SUBMIT` primește `baseVersion` nou, fiindcă utilizatorul tocmai a văzut acea versiune.

## Fotografii

`PUT /api/inspections/{id}/photos/{uuid}` cu imaginea în corp. Ordinea: creare și drafturi, apoi fotografii, apoi `SUBMIT` (după trimitere inspecția nu mai acceptă fotografii).

## Testare

Antetul `X-Simulate-Network: drop-response` procesează cererea, dar pierde răspunsul; `delay:3000` o întârzie. Funcționează doar cu `NETWORK_SIMULATOR=true`, în afara producției.

## În browser

| Situație | Ce se întâmplă | Unde |
|---|---|---|
| Reîncărcare fără rețea | service worker-ul dă pagina, IndexedDB dă datele | `src/sw.js`, `offline/db.js` |
| Răspuns bifat fără rețea | se scrie în IndexedDB, apoi apare „Salvat pe dispozitiv” | `offline/engine.js` |
| Pagină închisă chiar la bifare | ciorna este și în `localStorage` și se reia la pornire | `offline/journal.js` |
| Memorie plină pe dispozitiv | mesaj clar; textul scris rămâne în câmp și se salvează singur după eliberare | `components/DraftField.jsx`, `write` în `engine.js` |
| Cerere trimisă, răspuns pierdut | operația e marcată ca trimisă și nu se mai modifică; se retrimite identic | `claim` în `engine.js` |
| Același câmp, valori diferite | ecran cu ambele variante; inspecția nu mai trimite nimic până la alegere | `components/IssuePanel.jsx` |
| Inspecție anulată între timp | mesaj și buton de renunțare; nimic nu dispare singur | `components/IssuePanel.jsx` |
| Sesiune expirată | coada rămâne și pleacă după autentificare | `src/session.js` |
| Două taburi | un singur tab trimite, celălalt se actualizează | `offline/OfflineProvider.jsx` |
| Doi inspectori pe același telefon | câte o bază locală pentru fiecare cont | `offline/db.js` |

## Verificări cerute

| Cerință | Test automat |
|---|---|
| Mod avion, creare și editare | `e2e/offline.spec.js`, „mod avion” |
| Reîncărcare înainte de reconectare, minimum 10 minute | același test, cu `OFFLINE_MINUTES=10`; rezultat în [evidence](../evidence/e2e-offline-10-minute.txt) |
| Sincronizare după restart | același test: serverul este oprit brusc și repornit, iar tabul închis și redeschis |
| Retransmisii duplicate | `e2e/offline.spec.js`, „răspuns pierdut”; `integration/offline.test.js`, 20 de retransmisii simultane |
| Conflict | `e2e/offline.spec.js`, „conflict între telefon și tabletă”; `tests/engine.test.js` |

Extensiile opționale din fișă sunt făcute: conflicte pe câmp și micșorarea fotografiilor pe dispozitiv.
