// Demonstrația pachetelor OFF și EXT pe un server real, pornit separat, cu bază temporară.
//   npm run demo                            rapid
//   npm run demo -- --offline-minutes=10    rămâne cu adevărat offline 10 minute (cerința din fișă)
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { openDatabase } from '../src/db/index.js';
import { OfflineClient } from './offline-client.js';
import { SEED_PASSWORD, seed } from './seed-data.js';

const minutes = Number(process.argv.find((a) => a.startsWith('--offline-minutes='))?.split('=')[1] ?? 0);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-inspectii-'));
const url = 'http://localhost:3100';
const simUrl = 'http://localhost:4100';
const env = {
  ...process.env, NODE_ENV: 'development', PORT: '3100', DB_FILE: path.join(dir, 'demo.sqlite'),
  JWT_SECRET: randomBytes(32).toString('hex'), START_SIMULATOR: 'false', NETWORK_SIMULATOR: 'true', SIMULATOR_PORT: '4100',
  REGISTRY_URL: simUrl, REGISTRY_TIMEOUT_MS: '500', REGISTRY_BACKOFF_MS: '200', REGISTRY_POLL_MS: '100'
};

const children = new Set();
const waitFor = async (condition, what) => {
  for (let i = 0; i < 150; i += 1) {
    if (await condition().catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`Am așteptat prea mult: ${what}`);
};
const start = async (file, readyUrl) => {
  const child = spawn(process.execPath, [file], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  children.add(child);
  await waitFor(async () => (await fetch(readyUrl)).ok, file);
  return child;
};
const stop = (child) => new Promise((resolve) => {
  children.delete(child);
  child.once('exit', resolve);
  child.kill('SIGKILL');
});
const post = (target, body, token) => fetch(target, {
  method: 'POST', body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }
});
const step = (text) => console.log(`\n▶ ${text}`);
const check = (ok, text) => {
  if (!ok) throw new Error(`Verificare eșuată: ${text}`);
  console.log(`  ✓ ${text}`);
};

try {
  const db = await openDatabase(env.DB_FILE, { reset: true });
  await seed(db);
  await db.Delivery.destroy({ where: {} }); // demo-ul urmărește o singură livrare
  await db.close();
  await start('src/integration/simulator-server.js', `${simUrl}/_sim/state`);
  let server = await start('src/server.js', `${url}/api/health`);

  step('OFF 1. Inspectorul descarcă datele, apoi pierde rețeaua');
  const file = path.join(dir, 'telefon.json');
  let phone = new OfflineClient(file, url);
  await phone.login('inspector1@exemplu.ro', SEED_PASSWORD);
  await phone.pull();
  phone.online = false;
  const template = phone.state.templates[0];
  const answers = template.items.map((item) => ({
    itemId: item.id,
    value: { BOOLEAN: true, NUMBER: item.min ?? item.max ?? 1, TEXT: 'ok', CHOICE: item.options?.[0] }[item.type]
  }));
  const id = phone.create(template.id, phone.state.sites[0].id);
  phone.saveDraft(id, { answers, notes: 'Completată fără rețea' });
  phone.submit(id);
  check(phone.state.queue.length === 3, 'creare, completare și trimitere puse în coadă, pe disc');
  if (minutes) {
    console.log(`  … ${minutes} minute offline, început la ${new Date().toISOString()}`);
    await sleep(minutes * 60000);
    console.log(`  … sfârșit la ${new Date().toISOString()}`);
  }

  step('OFF 2. Pagina se reîncarcă înainte de revenirea online');
  phone = new OfflineClient(file, url);
  check(phone.state.queue.length === 3, 'coada a supraviețuit reîncărcării');

  step('OFF 3. Serverul procesează, dar răspunsul se pierde; apoi serverul este oprit brusc și repornit');
  const lost = await phone.sync({ 'X-Simulate-Network': 'drop-response' }).then(() => false, () => true);
  check(lost && phone.state.queue.length === 3, 'clientul nu știe dacă a reușit, deci păstrează coada');
  await stop(server);
  server = await start('src/server.js', `${url}/api/health`);
  const results = await phone.sync();
  check(results.every((r) => r.status === 'APPLIED' && r.duplicate), 'retransmiterea este recunoscută ca duplicat');
  const history = await phone.request('GET', `/inspections/${id}/history`);
  check(history.length === 3, `o singură inspecție, trei evenimente: ${history.map((e) => e.type).join(' → ')}`);

  step('OFF 4. Conflict: aceeași întrebare, răspunsuri diferite pe telefon și pe tabletă');
  const tablet = new OfflineClient(path.join(dir, 'tableta.json'), url);
  await tablet.login('inspector1@exemplu.ro', SEED_PASSWORD);
  await tablet.pull();
  await phone.pull();
  const shared = Object.values(phone.state.inspections).find((i) => i.status === 'ASSIGNED');
  const question = shared.template.items.find((i) => i.type === 'BOOLEAN');
  phone.saveDraft(shared.id, { answers: [{ itemId: question.id, value: true }] });
  tablet.saveDraft(shared.id, { answers: [{ itemId: question.id, value: false }] });
  await phone.sync();
  const [conflict] = await tablet.sync();
  check(conflict.status === 'CONFLICT', `conflict pe „${question.text}”: tabletă=false, server=true`);
  tablet.resolve(conflict.operationId, 'mine');
  check((await tablet.sync())[0].status === 'APPLIED', 'inspectorul alege varianta lui și sincronizarea reușește');

  step('EXT. Managerul aprobă, iar registrul extern răspunde prost de trei ori');
  await post(`${simUrl}/_sim/scenario`, { steps: ['timeout_after_save', 'error', 'rate_limit', 'ok'] });
  const login = await post(`${url}/api/auth/login`, { email: 'manager1@exemplu.ro', password: SEED_PASSWORD });
  const { token } = await login.json();
  const approved = await post(`${url}/api/inspections/${id}/transitions`, { action: 'approve', baseVersion: 3 }, token);
  check(approved.ok, 'aprobarea răspunde imediat, fără să aștepte registrul');
  let delivery;
  await waitFor(async () => {
    const res = await fetch(`${url}/api/inspections/${id}/delivery`, { headers: { Authorization: `Bearer ${token}` } });
    delivery = await res.json();
    return delivery.status === 'DELIVERED';
  }, 'livrarea către registru');
  const state = await (await fetch(`${simUrl}/_sim/state`)).json();
  check(delivery.attempts === 4, `livrat la încercarea ${delivery.attempts}: ${state.requests.map((r) => r.step).join(' → ')}`);
  check(state.reports.length === 1, `registrul are un singur raport: ${state.reports[0].reference}`);
  console.log('\nToate verificările au trecut.');
} catch (error) {
  console.error(`\n✗ ${error.message}`);
  process.exitCode = 1;
} finally {
  await Promise.all([...children].map(stop));
  fs.rmSync(dir, { recursive: true, force: true });
}
