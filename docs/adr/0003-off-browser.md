# ADR 0003: lucrul offline în browser (OFF)

**Problemă.** Contractul din ADR 0001 cere ca nicio acțiune să nu se piardă, deși pagina se poate reîncărca, închide sau rămâne fără rețea oricând, iar o cerere trimisă poate să nu mai primească răspuns.

**Alternative**

| Variantă | De ce nu |
|---|---|
| Doar `localStorage` | limită de circa 5 MB, fără tranzacții; nu încap fotografii |
| Se salvează local inspecția deja modificată | după un conflict nu se mai știe ce a scris utilizatorul și ce a venit de la server |
| Background Sync din service worker | lipsește din Safari și Firefox; ar dubla logica de trimitere |
| Workbox | util la strategii multiple de cache; aici ajunge una singură, de circa 40 de linii |

**Decizie**

1. **Baza și coada stau separat.** IndexedDB păstrează ultima variantă primită de la server și lista ordonată a operațiilor netrimise. Ecranul arată baza peste care se aplică operațiile.
2. **O operație trimisă este înghețată.** Înainte de cerere, operația se marchează `attempted`. O modificare ulterioară devine operație nouă, fiindcă serverul ar putea să o fi primit deja pe prima.
3. **Un singur loc scrie.** `engine.js` este singurul care modifică IndexedDB și care apelează `/api/sync`. Web Locks lasă un singur tab să trimită.
4. **Service worker doar pentru pagină.** Păstrează HTML, JS, CSS și fonturi. Nu atinge `/api`, deci nu poate arăta date vechi drept noi.
5. **Jurnal sincron.** Tranzacțiile IndexedDB aflate în curs se anulează la închiderea paginii. Ciorna se scrie întâi în `localStorage`, care este sincron, și se șterge după confirmare.

**Verificare.** `frontend/tests/engine.test.js` rulează motorul real cu backendul real, iar `frontend/e2e/offline.spec.js` rulează în Chrome cu serverul oprit. Fiecare regulă de mai sus a fost stricată intenționat, iar testele au picat (tabelul din [testing.md](../testing.md)).

**Defecte găsite astfel**

- *Pagină albă la reîncărcarea offline.* HTML-ul venea din cache, dar JS-ul nu: serverul trimite `Vary: Origin`, iar `<script type="module">` cere cu alt `Origin` decât instalarea. Soluția este `ignoreVary`.
- *Răspuns pierdut la închiderea paginii* la câteva milisecunde după bifare. Soluția este jurnalul de la punctul 5.
- *Memorie plină.* Aplicația afișa „Salvat pe server” deși salvarea eșuase, iar varianta eșuată rămânea în jurnal și ar fi înlocuit la următoarea pornire un răspuns mai nou. Acum anunță, păstrează textul și scoate varianta din jurnal.

**Limite**

- Este nevoie de HTTPS sau `localhost`. Altfel, aplicația afișează un mesaj și nu pornește.
- Aplicația cere stocare persistentă, dar browserul poate refuza. Atunci datele pot fi șterse când telefonul rămâne fără spațiu.
- Trimiterea are loc doar cu aplicația deschisă.
- Datele locale nu sunt criptate: cine are acces la telefonul deblocat le poate citi.
