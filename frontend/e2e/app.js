// Fiecare test pornește propriul server (backend + interfața construită + simulatorul registrului) și propria bază.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';

const BACKEND = path.resolve(import.meta.dirname, '../../backend');
const PASSWORD = 'Inspectii2026!'; // contul sintetic din seed

// Porturi fixe pentru fiecare worker, sub intervalul efemer. Într-un port efemer, verificarea „a pornit serverul?”
// poate primi chiar acel port ca sursă și se conectează la ea însăși, iar testul se blochează.
const portsFor = (worker) => [21000 + worker * 2, 21001 + worker * 2];
const run = (args, env) => spawn(process.execPath, args, { cwd: BACKEND, env, stdio: ['ignore', 'ignore', 'inherit'] });
const exited = (child) => new Promise((resolve) => { child.once('exit', resolve); });

async function startApp(worker) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inspectii-e2e-'));
  const [port, simPort] = portsFor(worker);
  const url = `http://localhost:${port}`;
  const simulator = `http://localhost:${simPort}`;
  const env = {
    ...process.env, NODE_ENV: 'test', PORT: String(port), DB_FILE: path.join(dir, 'e2e.sqlite'), JWT_SECRET: 'e'.repeat(40),
    FRONTEND_DIR: path.resolve(import.meta.dirname, '../dist'), START_SIMULATOR: 'true', REGISTRY_URL: simulator,
    REGISTRY_TIMEOUT_MS: '400', REGISTRY_BACKOFF_MS: '100', REGISTRY_POLL_MS: '100', REGISTRY_MAX_ATTEMPTS: '5'
  };
  await exited(run(['scripts/seed.js'], env));
  let server = null;
  const start = async () => {
    server = run(['src/server.js'], env);
    await expect.poll(() => fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false), { timeout: 15000 }).toBe(true);
  };
  const stop = async () => { if (server.exitCode !== null || server.signalCode) return; const done = exited(server); server.kill('SIGKILL'); await done; };
  await start();

  // Cereri directe la API, ca să pregătim date și să verificăm ce a ajuns cu adevărat pe server.
  const api = async (email, method, route, body) => {
    const login = await (await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })).json();
    const response = await fetch(`${url}/api${route}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.token}` }, ...(body && { body: JSON.stringify(body) })
    });
    return response.json();
  };
  return { url, simulator, api, start, stop, async close() { await stop(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

export const INSPECTOR = 'inspector1@exemplu.ro';
export const MANAGER = 'manager1@exemplu.ro';

export async function login(page, app, email) {
  await page.goto(app.url);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Parolă').fill(PASSWORD);
  await page.getByRole('button', { name: 'Intră în cont' }).click();
  if (email.startsWith('inspector')) {
    await expect(page.getByText('Totul este trimis.')).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready); // aplicația e salvată pe dispozitiv
  }
}

export const question = (page, text) => page.locator('.question', { hasText: text });

export const choose = (page, text, answer) => question(page, text).getByRole('radio', { name: answer, exact: true }).check();

// Asignează o inspecție nouă, cunoscută, pentru inspector1.
export async function assign(app, templateName = 'Protecția împotriva incendiilor') {
  const [users, templates, sites] = await Promise.all(['/users', '/templates', '/sites'].map((route) => app.api(MANAGER, 'GET', route)));
  return app.api(MANAGER, 'POST', '/inspections', {
    inspectorId: users.find((u) => u.email === INSPECTOR).id, siteId: sites[0].id, templateId: templates.find((t) => t.name === templateName).id
  });
}

export const test = base.extend({
  app: async ({}, use, info) => { const app = await startApp(info.parallelIndex); await use(app); await app.close(); }
});
export { expect };
