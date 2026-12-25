import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { openDatabase } from '../../src/db/index.js';
import { hashPassword } from '../../src/routes/auth.js';

export const PASSWORD = 'Parola-de-test-1';
export const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('imagine')]);

// Bază SQLite reală, pe disc, câte una pentru fiecare fișier de test.
export async function createContext(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inspectii-'));
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(32), NETWORK_SIMULATOR: 'true', LOGIN_LIMIT: '1000', ...env });
  const dbFile = path.join(dir, 'test.sqlite');
  const db = await openDatabase(dbFile);

  const passwordHash = await hashPassword(PASSWORD);
  const [manager, ana, dan] = await db.User.bulkCreate([
    { name: 'Manager', email: 'manager@test.ro', role: 'MANAGER', passwordHash },
    { name: 'Ana', email: 'ana@test.ro', role: 'INSPECTOR', passwordHash },
    { name: 'Dan', email: 'dan@test.ro', role: 'INSPECTOR', passwordHash }
  ]);
  const site = await db.Site.create({ name: 'Depozit', address: 'Str. Test 1', city: 'București' });
  const template = await db.Template.create({ name: 'Șablon' });
  const [safe, temp, state, obs] = await db.TemplateItem.bulkCreate([
    { templateId: template.id, position: 1, text: 'Sigur?', type: 'BOOLEAN', critical: true },
    { templateId: template.id, position: 2, text: 'Temperatura', type: 'NUMBER', min: 0, max: 5 },
    { templateId: template.id, position: 3, text: 'Stare', type: 'CHOICE', options: ['Bună', 'Slabă'] },
    { templateId: template.id, position: 4, text: 'Observații', type: 'TEXT', required: false }
  ]);

  const app = createApp(db, config);
  const tokens = {};
  for (const name of ['manager', 'ana', 'dan']) {
    const res = await request(app).post('/api/auth/login').send({ email: `${name}@test.ro`, password: PASSWORD });
    tokens[name] = res.body.token;
  }
  // as('ana', 'telefon-ana').get('/inspections')
  const as = (name, device) => Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map((method) => [
    method, (url) => {
      const req = request(app)[method](`/api${url}`).set('Authorization', `Bearer ${tokens[name]}`);
      return device ? req.set('X-Device-Id', device) : req;
    }
  ]));

  const ctx = {
    app, db, dbFile, dir, config, tokens, as,
    users: { manager, ana, dan }, site, template, items: { safe, temp, state, obs },
    fullAnswers: () => [
      { itemId: safe.id, value: true }, { itemId: temp.id, value: 4 }, { itemId: state.id, value: 'Bună' }
    ],
    async assign(name = 'ana', extra = {}) {
      const res = await as('manager').post('/inspections')
        .send({ templateId: template.id, siteId: site.id, inspectorId: ctx.users[name].id, ...extra });
      return res.body;
    },
    async submitted(name = 'ana') {
      const { id } = await ctx.assign(name);
      await as(name).patch(`/inspections/${id}`).send({ baseVersion: 1, answers: ctx.fullAnswers() });
      const res = await as(name).post(`/inspections/${id}/transitions`).send({ action: 'submit', baseVersion: 2 });
      return res.body;
    },
    async approved(name) {
      const { id, version } = await ctx.submitted(name);
      const res = await as('manager').post(`/inspections/${id}/transitions`).send({ action: 'approve', baseVersion: version });
      return res.body;
    },
    async close() {
      await db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  return ctx;
}

export const op = (type, inspectionId, payload = {}, baseVersion = 0) =>
  ({ operationId: randomUUID(), type, inspectionId, payload, baseVersion });

import http from 'node:http';
export const listen = (app) => new Promise((resolve) => {
  const server = http.createServer(app).unref().listen(0, () => resolve({
    url: `http://localhost:${server.address().port}`,
    close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); })
  }));
});
