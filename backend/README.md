# Backend

Node.js, Express, Sequelize, SQLite, Jest. Pornirea, conturile și comenzile sunt în [README-ul proiectului](../README.md).

## Structura

```
src/domain/        reguli pure: stări, răspunsuri, conflicte, backoff
src/services/      inspecții, sincronizare, livrări, raport
src/routes/        rutele HTTP
src/middleware/    autentificare, erori, simulator de rețea
src/integration/   clientul și simulatorul registrului extern
src/db/            modelele Sequelize
src/frontend.js    servește interfața construită
scripts/offline-client.js   client offline de referință, folosit în teste și în demo
docs/openapi.yaml  descrierea API-ului, servită la /api/docs
```

Contractul de sincronizare: [docs/packages/OFF.md](../docs/packages/OFF.md).
