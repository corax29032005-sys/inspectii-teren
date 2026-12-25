import { registryClient } from '../../src/integration/registry-client.js';
import { createSimulator } from '../../src/integration/simulator.js';
import { deliveryWorker } from '../../src/services/deliveries.js';
import { createContext, listen } from '../helpers/setup.js';

let ctx; let sim; let clock; let options; let worker;
const call = async (method, path, body) => {
  const res = await fetch(`${sim.url}${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) })
  });
  return res.status === 204 ? null : res.json();
};
const scenario = (...steps) => call('POST', '/_sim/scenario', { steps });
const delivery = async (id) => (await ctx.as('manager').get(`/inspections/${id}/delivery`)).body;

beforeAll(async () => {
  ctx = await createContext();
  sim = await listen(createSimulator());
});
beforeEach(async () => {
  await call('POST', '/_sim/reset');
  await ctx.db.Delivery.destroy({ where: {} });
  clock = Date.now() + 1000;
  options = { url: sim.url, timeoutMs: 150, maxAttempts: 4, backoffMs: 100, maxBackoffMs: 5000, pollMs: 10 };
  worker = deliveryWorker(ctx.db, registryClient(options), options, { now: () => new Date(clock), random: () => 1 });
});
afterAll(async () => { await sim.close(); await ctx.close(); });

// Avansăm ceasul în locul așteptării reale, deci testele sunt deterministe și rapide.
const attempt = async () => { clock += 10000; return worker.runOnce(); };

test('livrează raportul o singură dată', async () => {
  const { id } = await ctx.approved();
  await attempt();
  expect(await delivery(id)).toMatchObject({ status: 'DELIVERED', attempts: 1, lastError: null });
  expect((await delivery(id)).externalReference).toMatch(/^REG-/);
  expect(await attempt()).toBeNull();
});

test('timeout, eroare și rate limit: reîncearcă și reușește', async () => {
  const { id } = await ctx.approved();
  await scenario('timeout', 'error', 'rate_limit', 'ok');
  const seen = [];
  for (let i = 0; i < 4; i += 1) { const d = await attempt(); seen.push([d.status, d.attempts, d.lastError]); }
  expect(seen).toEqual([
    ['PENDING', 1, 'TIMEOUT'], ['PENDING', 2, 'HTTP_500'], ['PENDING', 3, 'RATE_LIMITED'], ['DELIVERED', 4, null]
  ]);
  expect((await call('GET', '/_sim/state')).reports).toHaveLength(1);
  expect((await delivery(id)).status).toBe('DELIVERED');
});

test('nu revine mai devreme decât cere Retry-After', async () => {
  await ctx.approved();
  await scenario('rate_limit');
  const failed = await attempt();
  expect(failed.nextAttemptAt.getTime() - clock).toBe(1000);
  clock += 999;
  expect(await worker.runOnce()).toBeNull();
  clock += 1;
  expect((await worker.runOnce()).status).toBe('DELIVERED');
});

test('timeout după salvare: a doua încercare nu creează un raport duplicat', async () => {
  const { id } = await ctx.approved();
  await scenario('timeout_after_save');
  expect((await attempt()).lastError).toBe('TIMEOUT');
  expect((await attempt()).status).toBe('DELIVERED');
  const state = await call('GET', '/_sim/state');
  expect(state.requests).toHaveLength(2);
  expect(state.reports).toEqual([{ key: `inspection:${id}`, reference: (await delivery(id)).externalReference }]);
});

test('un răspuns duplicat, al altei inspecții, nu este atribuit greșit', async () => {
  const first = await ctx.approved();
  await attempt();
  const second = await ctx.approved();
  await scenario('duplicate');
  expect(await attempt()).toMatchObject({ status: 'PENDING', lastError: 'MISMATCHED_RESPONSE' });
  expect((await attempt()).status).toBe('DELIVERED');
  const [a, b] = [await delivery(first.id), await delivery(second.id)];
  expect(a.externalReference).not.toBe(b.externalReference);
});

test('se oprește după numărul maxim de încercări; managerul poate relua', async () => {
  const { id } = await ctx.approved();
  await scenario('error', 'error', 'error', 'error');
  for (let i = 0; i < 4; i += 1) await attempt();
  expect(await delivery(id)).toMatchObject({ status: 'FAILED', attempts: 4, lastError: 'HTTP_500' });
  expect(await attempt()).toBeNull();
  // Eșecul integrării nu afectează inspecția.
  expect((await ctx.as('ana').get(`/inspections/${id}`)).body.status).toBe('APPROVED');

  const retry = () => ctx.as('manager').post(`/inspections/${id}/delivery/retries`);
  expect((await retry()).status).toBe(202);
  expect((await attempt()).status).toBe('DELIVERED');
  expect((await retry()).status).toBe(409);
});

test('o eroare definitivă nu se reîncearcă', async () => {
  await ctx.approved();
  await scenario('reject');
  expect(await attempt()).toMatchObject({ status: 'FAILED', attempts: 1, lastError: 'HTTP_422' });
});

test('livrarea întreruptă de căderea serverului se reia după expirarea rezervării', async () => {
  const { id } = await ctx.approved();
  await ctx.db.Delivery.update({ status: 'SENDING', attempts: 1, leaseUntil: new Date(clock + 500) }, { where: { inspectionId: id } });
  expect(await worker.runOnce()).toBeNull(); // rezervarea este încă valabilă
  clock += 501;
  expect(await worker.runOnce()).toMatchObject({ status: 'DELIVERED', attempts: 2 });

  const other = await ctx.approved();
  await ctx.db.Delivery.update({ status: 'SENDING', attempts: 4, leaseUntil: new Date(clock) }, { where: { inspectionId: other.id } });
  expect(await attempt()).toMatchObject({ status: 'FAILED', lastError: 'INTERRUPTED' });
});

test('doi lucrători nu trimit aceeași livrare', async () => {
  await ctx.approved();
  clock += 10000;
  const second = deliveryWorker(ctx.db, registryClient(options), options, { now: () => new Date(clock) });
  const results = await Promise.all([worker.runOnce(), second.runOnce()]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect((await call('GET', '/_sim/state')).requests).toHaveLength(1);
});

test('registru oprit sau răspuns neinteligibil: eroare care se reîncearcă', async () => {
  await expect(registryClient({ url: 'http://localhost:1', timeoutMs: 500 }).send('k', {}))
    .rejects.toMatchObject({ code: 'NETWORK', retryable: true });
  const odd = await listen((_req, res) => res.end('<html>'));
  await expect(registryClient({ url: odd.url, timeoutMs: 500 }).send('k', {}))
    .rejects.toMatchObject({ code: 'INVALID_RESPONSE', retryable: true });
  await odd.close();
});

test('bucla pornită livrează singură și se oprește curat', async () => {
  const { id } = await ctx.approved();
  worker.start();
  for (let i = 0; i < 100 && (await delivery(id)).status !== 'DELIVERED'; i += 1) await new Promise((r) => setTimeout(r, 20));
  await worker.stop();
  expect((await delivery(id)).status).toBe('DELIVERED');
});

test('simulatorul refuză pași necunoscuți și cereri fără cheie', async () => {
  expect((await scenario('explozie')).error).toBeDefined();
  expect((await call('POST', '/reports', {})).error).toContain('Idempotency-Key');
});
