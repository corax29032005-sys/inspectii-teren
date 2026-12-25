# Arhitectură

```mermaid
flowchart LR
    subgraph Browser
      UI[Ecrane React] --> E[Motor offline]
      E --> IDB[(IndexedDB<br/>bază + coadă)]
      SW[Service worker] -.->|pagina, fără rețea| UI
    end
    E -->|/api/sync| R[Rute Express]
    UI -->|REST /api, manager| R
    R --> I[Serviciul de inspecții]
    R --> S[Sincronizare] --> I
    I --> D[Reguli de domeniu]
    I --> DB[(SQLite)]
    W[Lucrător livrări] --> DB
    W -->|Idempotency-Key| X[Registru extern<br/>sau simulator]
```

API-ul online și sincronizarea folosesc **același** serviciu de inspecții, deci regulile nu pot diferi între ele.

În producție, Express servește și interfața construită, deci totul are o singură origine.

## Interfața

- **Inspectorul lucrează mereu local.** Ecranele lui citesc din IndexedDB și scriu operații în coadă, cu sau fără rețea. Nu există două moduri de lucru, deci nici diferențe între ele. Detalii în [ADR 0003](adr/0003-off-browser.md).
- **Managerul lucrează online.** Aprobă și asignează direct prin API; o aprobare pe date vechi ar fi oricum refuzată.
- **Filtrele, ordinea și pagina stau în adresă**, deci o listă filtrată se poate reîncărca sau trimite ca link.

| Bibliotecă | De ce |
|---|---|
| `react-router` | adrese pentru fiecare ecran |
| `idb` | IndexedDB cu promisiuni, în loc de evenimente |
| `lucide-react` | iconițe |
| `@fontsource-variable/public-sans` | fontul vine de pe server, deci există și offline |

## Date

```mermaid
erDiagram
    User ||--o{ Inspection : "completează"
    Site ||--o{ Inspection : ""
    Template ||--|{ TemplateItem : ""
    Template ||--o{ Inspection : ""
    Inspection ||--o{ Answer : ""
    TemplateItem ||--o{ Answer : ""
    Inspection ||--o{ Photo : ""
    Inspection ||--|{ InspectionEvent : "istoric"
    Inspection ||--o| Delivery : "outbox"
    User ||--o{ SyncOperation : "deduplicare"
```

## Concurență

SQLite acceptă o singură scriere la un moment dat. `db.write` pune scrierile la coadă în proces și deschide tranzacții `IMMEDIATE`; WAL lasă citirile să continue. Corectitudinea nu depinde de coadă: actualizarea condiționată de versiune și indexurile unice rămân valabile și cu mai multe procese.

## Securitate

- **Parole:** bcrypt, cost 10. Hash-ul este exclus implicit din interogări.
- **Sesiune:** JWT de 12 ore în antetul `Authorization`, ca să reziste unei zile offline. Rolul și starea contului se citesc din bază la fiecare cerere. API-ul nu folosește cookie-uri, deci nu e expus la CSRF. Tokenul stă în `localStorage`, deci un XSS l-ar expune: React scapă textul, nu se inserează HTML brut, iar CSP permite doar scripturi de pe aceeași origine.
- **Date locale:** câte o bază IndexedDB pentru fiecare cont, ștearsă la ieșire dacă nu mai sunt modificări netrimise.
- **CORS:** doar originile din `CORS_ORIGINS`.
- **Login:** cel mult 20 de încercări greșite la 15 minute pe adresă IP; același răspuns pentru cont inexistent și parolă greșită.
- **Intrări:** validate cu zod; interogări parametrizate; tipul fotografiei se verifică după conținut.
- **Erori:** detaliile interne ajung doar în jurnalul serverului, fără corpul cererii sau token.

## Limite cunoscute

- Schema se creează cu `sync()`. O schimbare de model cere `npm run seed` (care șterge datele) sau migrări.
- Fotografiile stau în baza de date. E simplu și tranzacțional, dar la volum mare ar trebui mutate pe disc.
- `SyncOperation` crește nelimitat; o curățare după câteva luni ar fi suficientă.
- `npm audit` semnalează `tar`, adus de `sqlite3`. Este folosit doar la instalare, pentru dezarhivarea binarului, nu de server la rulare. Se rezolvă când `sqlite3` trece la `tar` 8.
