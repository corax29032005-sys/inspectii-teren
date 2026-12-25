# Cerințe

## Roluri

| Operație | Inspector | Manager |
|---|:-:|:-:|
| Vede inspecții | doar ale lui | toate |
| Creează o inspecție | pentru el | pentru orice inspector |
| Completează, adaugă fotografii, trimite | ale lui | nu |
| Aprobă, respinge, anulează, realocă | nu | da |
| Șabloane, locații, utilizatori, raport central | citește șabloane active și locații | da |

O inspecție străină răspunde 404, la fel ca una inexistentă.

## Fluxuri și criterii de acceptare

1. **Inspecție asignată.** Managerul asignează, inspectorul completează și trimite. *Acceptare:* trimiterea este refuzată cât timp lipsesc răspunsuri obligatorii; scorul se calculează pe server.
2. **Verificare.** Managerul aprobă sau respinge cu motiv, iar inspectorul corectează și retrimite. *Acceptare:* o versiune învechită nu poate fi aprobată.
3. **Lucru offline.** Inspectorul creează și completează fără rețea, reîncarcă pagina și sincronizează. *Acceptare:* nimic pierdut la reîncărcare, închidere sau sesiune expirată; fără duplicate; conflictele sunt semnalate, nu suprascrise.
4. **Raportare externă.** O inspecție aprobată ajunge în registrul extern. *Acceptare:* un singur raport, indiferent de timeouturi și reîncercări.

## Stări

```mermaid
stateDiagram-v2
    [*] --> ASSIGNED
    ASSIGNED --> IN_PROGRESS: prima completare
    IN_PROGRESS --> SUBMITTED: submit (inspector)
    SUBMITTED --> APPROVED: approve (manager)
    SUBMITTED --> REJECTED: reject (manager)
    REJECTED --> IN_PROGRESS: corectare
    ASSIGNED --> CANCELLED: cancel (manager)
    IN_PROGRESS --> CANCELLED: cancel (manager)
    REJECTED --> CANCELLED: cancel (manager)
```

## Invariante

| Regulă | Unde este protejată |
|---|---|
| O inspecție retransmisă nu se dublează | cheia primară UUID și indexul unic `(userId, operationId)` |
| Două modificări nu produc aceeași versiune | `UPDATE ... WHERE version = ?` și indexul unic `(inspectionId, version)` |
| Un singur răspuns pe întrebare | index unic `(inspectionId, templateItemId)` |
| O singură livrare pe inspecție | index unic pe `inspectionId` și pe `idempotencyKey` |
| Un șablon folosit nu se modifică | verificare în tranzacție |
| Inspecțiile altora rămân private | filtrul de proprietar din serviciul comun tuturor rutelor |

## Unde este fiecare cerință

| Cerință din specificație | Implementare | Verificare |
|---|---|---|
| Două roluri, autorizare pe server | `middleware/auth.js`, filtrul de proprietar din serviciu | `api.test.js`, `manager.spec.js` |
| Trei fluxuri complete | cele patru de mai sus | `manager.spec.js`, `offline.spec.js` |
| Flux cu stări | `domain/state-machine.js` | `domain.test.js`, toate combinațiile |
| Validare, erori, stări de încărcare | `validation.js`; `hooks/useApi.js`, `components/ui.jsx` | `api.test.js` |
| Filtrare, ordonare, paginare | `/api/inspections`; lista managerului | `api.test.js`, `manager.spec.js` |
| Serviciu extern | registrul, cu simulator local | `registry.test.js`, `manager.spec.js` |
| Interfață responsivă | `styles.css` | verificată la 390 și 1280 px |
| Minimum 30 de inspecții seed | 40 | `npm run setup` |
| Minimum 10 minute offline, cu reîncărcare | pachetul OFF | [evidence](evidence/e2e-offline-10-minute.txt) |

## Decizii luate, de confirmat cu echipa sau profesorul

- Inspectorii pot crea și inspecții proprii, neasignate. Fișa cere „creare/editare offline”.
- O inspecție începută nu se mai realocă, fiindcă datele completate offline de primul inspector s-ar pierde.
- „Raport central” înseamnă sumarul din `/api/reports/summary` plus registrul extern.
