// Test de încărcare reproductibil: trei niveluri, bază temporară cu 500 de inspecții.
//   npm run load                    20 s pe nivel
//   npm run load -- --seconds=5
// Fiecare utilizator virtual trimite cererile una după alta, fără pauză.
import { fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { openDatabase } from '../src/db/index.js';
import { SEED_PASSWORD, seed } from '../scripts/seed-data.js';

const LEVELS = [5, 20, 60];
const OBJECTIVE = { p95: 300, errorRate: 0.01 };
const seconds = Number(process.argv.find((a) => a.startsWith('--seconds='))?.split('=')[1] ?? 20);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'load-inspectii-'));
const url = 'http://localhost:3200/api';

const db = await openDatabase(path.join(dir, 'load.sqlite'), { reset: true });
await seed(db, { count: 500 });
await db.close();
const server = fork(new URL('./server.js', import.meta.url), {
  env: {
    ...process.env, NODE_ENV: 'production', PORT: '3200', DB_FILE: path.join(dir, 'load.sqlite'),
    JWT_SECRET: randomBytes(32).toString('hex'), REGISTRY_URL: 'http://localhost:1', REGISTRY_POLL_MS: '60000'
  },
  stdio: ['ignore', 'ignore', 'inherit', 'ipc']
});
const usage = () => new Promise((resolve) => { server.once('message', resolve); server.send('usage'); });

async function call(token, method, target, body, device) {
  const res = await fetch(url + target, {
    method,
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(device && { 'X-Device-Id': device })
    },
    ...(body && { body: JSON.stringify(body) })
  });
  return { ok: res.ok, data: await res.json() };
}

async function prepare(i) {
  const email = `inspector${(i % 5) + 1}@exemplu.ro`;
  const { data } = await call('', 'POST', '/auth/login', { email, password: SEED_PASSWORD });
  const { data: snapshot } = await call(data.token, 'GET', '/sync/snapshot');
  return { token: data.token, device: randomUUID(), editable: snapshot.inspections.filter((x) => x.status !== 'SUBMITTED') };
}

// Amestecul: 50% listă, 25% detaliu, 20% sincronizare de draft, 5% descărcarea datelor offline.
async function operation(user) {
  const inspection = user.editable[Math.floor(Math.random() * user.editable.length)];
  const dice = Math.random();
  if (dice < 0.5) return ['listă', await call(user.token, 'GET', '/inspections?status=IN_PROGRESS,ASSIGNED&sort=-dueDate')];
  if (dice < 0.75) return ['detaliu', await call(user.token, 'GET', `/inspections/${inspection.id}`)];
  if (dice < 0.8) return ['date offline', await call(user.token, 'GET', '/sync/snapshot')];
  const result = await call(user.token, 'POST', '/sync', {
    operations: [{
      operationId: randomUUID(), type: 'SAVE_DRAFT', inspectionId: inspection.id,
      baseVersion: inspection.version, payload: { notes: randomUUID() }
    }]
  }, user.device);
  // Utilizatorii virtuali împart 5 conturi, deci apar și conflicte reale. Sunt răspunsuri corecte (200).
  if (result.ok) inspection.version = result.data.inspections[0].version;
  return ['sincronizare', result];
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] ?? 0;
const stats = (samples) => {
  const times = samples.map((s) => s.ms).sort((a, b) => a - b);
  return {
    count: samples.length, p50: Math.round(percentile(times, 0.5)), p95: Math.round(percentile(times, 0.95)),
    errors: samples.filter((s) => !s.ok).length
  };
};

const report = {
  date: new Date().toISOString(), node: process.version, cpu: os.cpus()[0]?.model, cores: os.cpus().length,
  seconds, objective: OBJECTIVE, levels: []
};
try {
  for (let i = 0; !(await fetch(`${url}/health`).then((r) => r.ok, () => false)); i += 1) {
    if (i > 100) throw new Error('Serverul nu a pornit.');
    await sleep(100);
  }
  for (const vus of LEVELS) {
    const users = [];
    for (let i = 0; i < vus; i += 1) users.push(await prepare(i));
    const samples = [];
    const before = await usage();
    const start = performance.now();
    await Promise.all(users.map(async (user) => {
      while (performance.now() - start < seconds * 1000) {
        const t = performance.now();
        const [name, { ok }] = await operation(user).catch(() => ['eroare de rețea', { ok: false }]);
        samples.push({ name, ok, ms: performance.now() - t });
      }
    }));
    const elapsed = (performance.now() - start) / 1000;
    const after = await usage();
    const total = stats(samples);
    const cpuSeconds = (after.cpu.user + after.cpu.system - before.cpu.user - before.cpu.system) / 1e6;
    const byName = {};
    for (const sample of samples) (byName[sample.name] ??= []).push(sample);
    const operations = Object.fromEntries(Object.entries(byName).map(([name, list]) => [name, stats(list)]));
    const errorRate = total.errors / samples.length;
    const level = {
      vus, rps: Math.round(samples.length / elapsed), ...total, errorRate,
      cpuPercent: Math.round((cpuSeconds / elapsed) * 100), rssMb: Math.round(after.rss / 1048576),
      meetsObjective: total.p95 <= OBJECTIVE.p95 && errorRate <= OBJECTIVE.errorRate, operations
    };
    report.levels.push(level);
    console.log(`\n${vus} utilizatori virtuali`);
    console.table({ total, ...operations });
    console.log(`${level.rps} cereri/s, CPU ${level.cpuPercent}%, memorie ${level.rssMb} MB, obiectiv ${level.meetsObjective ? 'atins' : 'ratat'}`);
  }
  fs.writeFileSync('load/results.json', `${JSON.stringify(report, null, 2)}\n`);
  console.log('\nRezultatele sunt în load/results.json');
} finally {
  server.kill('SIGKILL');
  await sleep(200);
  fs.rmSync(dir, { recursive: true, force: true });
}
