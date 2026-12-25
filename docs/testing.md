# Testare

| Nivel | Comandă | Teste | Ce rulează |
|---|---|---:|---|
| Unitate și integrare, backend | `npm test` | 122 | reguli pure; API și persistență pe SQLite real, pe disc |
| Unitate și integrare, frontend | `npm test` | 33 | motorul offline real, cu backendul real; IndexedDB în memorie |
| E2E | `npm run e2e` | 10 | Chrome, serverul, baza și simulatorul registrului, câte un set pentru fiecare test |

## Acoperire

`npm run coverage`:

| | Statements | Branches |
|---|---:|---:|
| Prag cerut (backend) | 70% | 60% |
| Backend | 99,7% | 95,6% |
| Frontend, motorul offline și clientul API | 94,9% | 90,4% |

**Excluderi, backend:** `src/server.js` și `src/integration/simulator-server.js`, care doar pornesc procesele. Sunt rulate de `npm run demo` și de testele E2E.
**Excluderi, frontend:** ecranele, `OfflineProvider.jsx`, `image.js` și `sw.js`. Au nevoie de un browser real și sunt parcurse de testele E2E, care nu produc raport de acoperire.

## Ce acoperă fiecare fișier

| Fișier | Acoperă |
|---|---|
| `backend/__tests__/unit/domain.test.js` | toate combinațiile acțiune × stare, validarea răspunsurilor, scor, conflicte, backoff |
| `backend/__tests__/integration/api.test.js` | autentificare, permisiuni, fluxul complet, paginare, fotografii, raport, 20 de aprobări simultane |
| `backend/__tests__/integration/offline.test.js` | pachetul OFF, pe server |
| `backend/__tests__/integration/registry.test.js` | pachetul EXT |
| `backend/__tests__/integration/frontend.test.js` | servirea interfeței construite |
| `frontend/tests/operations.test.js` | regulile cozii: îmbinare, ordine, loturi, rezolvarea conflictelor |
| `frontend/tests/engine.test.js` | răspuns pierdut, închidere în timpul salvării, memorie plină, conflicte, sesiune expirată, fotografii, conturi separate |
| `frontend/e2e/offline.spec.js` | mod avion, retransmisie, conflict între două dispozitive, fotografie, sesiune expirată, memorie plină |
| `frontend/e2e/manager.spec.js` | fluxul complet cu defecte ale registrului, filtre, permisiuni, șabloane |

## Verificarea testelor

Coverage-ul nu arată dacă un test ar observa un defect. Am stricat intenționat câte o regulă:

| Backend | Teste picate |
|---|---:|
| fără deduplicarea operațiilor | 6 |
| fără detectarea conflictelor | 3 |
| fără filtrul de proprietar din serviciu | 3 |
| fără filtrul de proprietar din listă | 1 |
| fără limită de reîncercări | 2 |
| răspuns extern acceptat cu altă cheie | 1 |

| Frontend | Teste picate |
|---|---:|
| inspecția cu probleme nu mai este blocată | 13 |
| coada se golește la eroare de rețea | 6 |
| o operație deja trimisă poate fi modificată | 3 |
| operațiile nu se marchează ca trimise | 3 |
| `baseVersion` ridicat la toate ciornele după un conflict | 2 |
| fotografiile sar peste ordine | 2 |
| fără jurnalul de la închiderea paginii | 1 |
| o ciornă refuzată din lipsă de spațiu rămâne în jurnal | 1 |
| aceeași bază locală pentru toate conturile | 1 |
| descărcarea șterge inspecțiile netrimise | 1 |
| service worker fără `ignoreVary` (E2E) | 1 |

## Dovezi

- [e2e-offline-10-minute.txt](evidence/e2e-offline-10-minute.txt): Chrome, 10 minute reale offline, reîncărcare, tab închis și redeschis, server repornit.
- [demo-api-10-minute.txt](evidence/demo-api-10-minute.txt): același scenariu la nivel de API, plus conflict și defectele registrului.

## Lacune și riscuri

| Netestat | Risc |
|---|---|
| Telefon fizic, Safari, Firefox | mediu: testele rulează doar în Chrome pe calculator |
| Memorie plină chiar la pornire, cu o ciornă în jurnal | mic: ciorna din ultimele milisecunde s-ar pierde. Memoria plină în timpul completării este testată, dar cu eroarea simulată |
| Actualizarea aplicației cu operații vechi în coadă | mic acum, mare dacă se schimbă formatul operațiilor |
| Mai multe procese Node pe aceeași bază | mic: indexurile unice rămân valabile |
| Accesibilitate cu cititor de ecran | necunoscut |

**Instabilitate cunoscută.** De cinci ori în timpul dezvoltării, Chrome nu a răspuns la deschiderea unei ferestre noi, înainte ca testul să înceapă (`browser.newContext: Test ended`). Cauza nu este confirmată. Playwright reia testul o singură dată și îl raportează ca „flaky”, nu ca trecut din prima.
