# Utilizarea AI

**Instrument:** Claude (Anthropic), prin Claude Code.

| Parte | Contribuția agentului |
|---|---|
| Backend, testele și documentația lui | prima versiune, pornind de la fișa temei 7 și de la specificația generală |
| Interfața, motorul offline, testele lor | prima versiune, pornind de la contractul din `docs/packages/OFF.md` |
| Integrare | a găsit și a corectat defectele de mai jos, a rulat măsurătorile și a actualizat documentația |

> **De completat de fiecare membru:** ce a citit și verificat, ce a modificat, ce a decis singur.

## Caz tehnic: [nume student]

| | |
|---|---|
| Cerință | |
| Ce a propus agentul | |
| Cum am inspectat sau verificat | |
| Defect sau limitare găsită | |
| Remediere | |
| Rezultat măsurat | |

## Puncte de plecare

Defecte reale din codul generat, care se pot reproduce. Alege unul, citește codul, refă pașii și scrie cazul cu propriile observații.

**1. Suprascriere pe tăcute după un conflict.** Contractul inițial cerea ca `baseVersion` să crească la toate operațiile rămase, iar o ciornă ulterioară suprascria astfel altă întrebare, schimbată de celălalt dispozitiv.
- Cod: `resolveDrafts` în `frontend/src/offline/operations.js` și `resolve` în `backend/scripts/offline-client.js`.
- Reproducere: pune versiunea nouă și la ciornele ulterioare, apoi rulează `npm test`. Pică testele „rezolvarea unui câmp nu suprascrie pe tăcute…”.

**2. Pagină albă la reîncărcarea offline.** HTML-ul venea din cache, JS-ul nu, din cauza antetului `Vary: Origin`.
- Cod: `frontend/src/sw.js`.
- Reproducere: șterge `ignoreVary: true`, apoi rulează `npm run e2e`. Pică testul „mod avion”.

**3. Răspuns pierdut la închiderea paginii.** Tranzacția IndexedDB se anulează dacă pagina se închide la câteva milisecunde după bifare.
- Cod: `frontend/src/offline/journal.js` și `saveDraft` în `engine.js`.
- Reproducere: scoate apelul `journal.add`. Pică testul „pagina închisă chiar în timpul salvării”.

**4. Descărcare lentă a datelor offline (N+1).** Prima versiune a `/api/sync/snapshot` făcea câte 6 interogări pentru fiecare inspecție. Testele treceau, dar testul de încărcare a arătat p50 = 745 ms.
- Cod: `getDetails` în `backend/src/services/inspections.js`.
- Date: `docs/evidence/load-linux-inainte.json` și `load-linux-dupa.json`.

**5. Memorie plină pe telefon.** Dacă salvarea eșua, subsolul spunea „Salvat pe server”, textul scris dispărea, iar varianta eșuată putea înlocui mai târziu un răspuns mai nou. Nici cele 32 de teste ale frontendului, nici coverage-ul de 95% nu au arătat asta.
- Cod: `write` și `saveDraft` în `frontend/src/offline/engine.js`, `frontend/src/components/DraftField.jsx`.
- Reproducere: șterge linia `if (isFull(error.cause)) saved();`, apoi rulează `npm test`. Pică testul „memorie plină”.
