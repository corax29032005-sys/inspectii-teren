import { createHash } from 'node:crypto';
import express from 'express';

// Substitutul local al Registrului Central. Comportamentul se programează determinist:
//   POST /_sim/scenario { "steps": ["timeout", "error", "ok"] }
// Fiecare cerere consumă un pas; după ultimul pas, simulatorul răspunde normal.
//   ok                 salvează și răspunde
//   error              500, fără să salveze
//   rate_limit         429 cu Retry-After: 1
//   timeout            nu răspunde și nu salvează
//   timeout_after_save salvează, dar nu răspunde (cazul care produce duplicate în practică)
//   duplicate          retrimite răspunsul cererii anterioare
//   reject             422, eroare definitivă
export const STEPS = ['ok', 'error', 'rate_limit', 'timeout', 'timeout_after_save', 'duplicate', 'reject'];

export function createSimulator() {
  const app = express();
  let steps = [];
  let lastReceipt = null;
  let requests = [];
  const reports = new Map();

  app.use(express.json({ limit: '1mb' }));

  app.post('/reports', (req, res) => {
    const key = req.get('Idempotency-Key');
    if (!key) return res.status(400).json({ error: 'Idempotency-Key lipsește' });
    const step = steps.shift() ?? 'ok';
    requests.push({ key, step });

    if (step === 'error') return res.status(500).json({ error: 'Eroare simulată' });
    if (step === 'rate_limit') return res.set('Retry-After', '1').status(429).json({ error: 'Prea multe cereri' });
    if (step === 'reject') return res.status(422).json({ error: 'Raport respins' });
    if (step === 'timeout') return undefined;
    if (step === 'duplicate' && lastReceipt) return res.json(lastReceipt);

    const duplicate = reports.has(key);
    if (!duplicate) {
      const reference = `REG-${createHash('sha256').update(key).digest('hex').slice(0, 12).toUpperCase()}`;
      reports.set(key, { reference, report: req.body });
    }
    if (step === 'timeout_after_save') return undefined;
    lastReceipt = { reference: reports.get(key).reference, idempotencyKey: key, duplicate };
    return res.status(duplicate ? 200 : 201).json(lastReceipt);
  });

  app.post('/_sim/scenario', (req, res) => {
    const next = req.body?.steps;
    if (!Array.isArray(next) || !next.every((s) => STEPS.includes(s))) {
      return res.status(400).json({ error: `steps trebuie să conțină doar: ${STEPS.join(', ')}` });
    }
    steps = [...next];
    return res.json({ steps });
  });
  app.get('/_sim/state', (_req, res) => {
    res.json({ steps, requests, reports: [...reports].map(([key, { reference }]) => ({ key, reference })) });
  });
  app.post('/_sim/reset', (_req, res) => {
    steps = []; requests = []; lastReceipt = null; reports.clear();
    res.sendStatus(204);
  });
  return app;
}
