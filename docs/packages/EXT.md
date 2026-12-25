# Pachetul EXT: registrul extern și simulatorul

## Contract

`POST {REGISTRY_URL}/reports` cu antetul `Idempotency-Key`. Răspuns 201 (sau 200 la duplicat):

```json
{ "reference": "REG-8D3B4F7BCCF7", "idempotencyKey": "inspection:uuid", "duplicate": false }
```

## Programarea defectelor

```bash
curl -X POST http://localhost:4001/_sim/scenario -H "Content-Type: application/json" \
  -d '{"steps":["timeout_after_save","error","rate_limit","ok"]}'
```

| Pas | Comportament | Reacția backendului |
|---|---|---|
| `timeout` | nu răspunde | reîncearcă |
| `timeout_after_save` | salvează, dar nu răspunde | reîncearcă, fără raport dublu |
| `error` | 500 | reîncearcă |
| `rate_limit` | 429, `Retry-After: 1` | așteaptă cel puțin atât |
| `duplicate` | repetă răspunsul cererii anterioare | îl refuză, dacă are altă cheie |
| `reject` | 422 | `FAILED`, fără reîncercare |

`GET /_sim/state` arată cererile primite și rapoartele salvate, iar `POST /_sim/reset` golește simulatorul.
Starea unei livrări: `GET /api/inspections/{id}/delivery`.

În aplicație, managerul vede starea livrării, numărul de încercări și ultima eroare pe pagina inspecției aprobate. O livrare `FAILED` are buton de reluare, iar raportul central numără livrările pe stări.

## Demonstrație în aplicație

1. Rulează comanda de mai sus, care programează trei defecte.
2. Aprobă ca manager o inspecție trimisă. Aprobarea răspunde imediat.
3. Pagina arată încercările, apoi „Livrat” cu referința din registru.
4. `curl http://localhost:4001/_sim/state` arată patru cereri și un singur raport nou.

## Verificări cerute

| Cerință | Test automat |
|---|---|
| Timeout, eroare, 429, răspuns duplicat | `backend/__tests__/integration/registry.test.js` |
| Reîncercări limitate | același fișier; după `REGISTRY_MAX_ATTEMPTS` livrarea devine `FAILED` |
| Fluxul din interfață, cu defecte programate | `frontend/e2e/manager.spec.js`, „fluxul complet” |
| Demonstrație la nivel de API | `npm run demo` |
