import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { createContext } from '../helpers/setup.js';

let ctx;
let dir;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'frontend-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<title>Aplicația</title>');
  fs.writeFileSync(path.join(dir, 'sw.js'), '// sw');
  fs.writeFileSync(path.join(dir, 'assets', 'index-abc.js'), '// js');
  ctx = await createContext({ FRONTEND_DIR: dir });
});
afterAll(async () => { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test.each(['/', '/inspectii/123'])('%s pornește aplicația', async (url) => {
  const res = await request(ctx.app).get(url);
  expect(res.status).toBe(200);
  expect(res.text).toContain('Aplicația');
  expect(res.headers['cache-control']).toBe('no-cache');
  expect(res.headers['content-security-policy']).toContain('blob:');
});

test('fișierele cu hash se păstrează în cache, service worker-ul se verifică mereu', async () => {
  expect((await request(ctx.app).get('/assets/index-abc.js')).headers['cache-control']).toContain('immutable');
  expect((await request(ctx.app).get('/sw.js')).headers['cache-control']).toBe('no-cache');
});

test('un fișier lipsă și o rută API necunoscută nu primesc pagina aplicației', async () => {
  expect((await request(ctx.app).get('/assets/lipsa.js')).status).toBe(404);
  const api = await ctx.as('ana').get('/nu-exista');
  expect(api.status).toBe(404);
  expect(api.body.error.code).toBe('NOT_FOUND');
});

test('fără interfață construită rămâne doar API-ul', async () => {
  fs.renameSync(path.join(dir, 'index.html'), path.join(dir, 'altceva.html'));
  expect((await request(ctx.app).get('/')).status).toBe(404);
});
