import { randomUUID } from 'node:crypto';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { OfflineClient } from '../../scripts/offline-client.js';
import { createApp } from '../../src/app.js';
import { openDatabase } from '../../src/db/index.js';
import { PASSWORD, PNG, createContext, listen, op } from '../helpers/setup.js';

let ctx; let as;
beforeAll(async () => { ctx = await createContext(); as = ctx.as; });
afterAll(() => ctx.close());

const send = (user, device, ...operations) => as(user, device).post('/sync').send({ operations });
const statuses = (res) => res.body.results.map((r) => r.status);
const answer = (item, value) => ({ answers: [{ itemId: ctx.items[item].id, value }] });

describe('OFF: retransmisii', () => {
  test('inspecția creată, completată și trimisă offline ajunge o singură dată', async () => {
    const id = randomUUID();
    const queue = [
      op('CREATE_INSPECTION', id, { templateId: ctx.template.id, siteId: ctx.site.id }),
      op('SAVE_DRAFT', id, { answers: ctx.fullAnswers() }),
      op('SUBMIT', id)
    ];
    const first = await send('ana', 'telefon-1', ...queue);
    expect(statuses(first)).toEqual(['APPLIED', 'APPLIED', 'APPLIED']);
    expect(first.body.inspections[0]).toMatchObject({ id, status: 'SUBMITTED', version: 3 });

    const again = await send('ana', 'telefon-1', ...queue);
    expect(statuses(again)).toEqual(['APPLIED', 'APPLIED', 'APPLIED']);
    expect(again.body.results.every((r) => r.duplicate)).toBe(true);
    expect(await ctx.db.InspectionEvent.count({ where: { inspectionId: id } })).toBe(3);
  });

  test('20 de retransmisii simultane produc un singur efect', async () => {
    const id = randomUUID();
    const create = op('CREATE_INSPECTION', id, { templateId: ctx.template.id, siteId: ctx.site.id });
    const responses = await Promise.all(Array.from({ length: 20 }, () => send('ana', 'telefon-1', create)));
    expect(responses.filter((r) => !r.body.results[0].duplicate)).toHaveLength(1);
    expect(await ctx.db.Inspection.count({ where: { id } })).toBe(1);
    expect(await ctx.db.SyncOperation.count({ where: { operationId: create.operationId } })).toBe(1);
  });

  test('aceeași inspecție sub alt operationId tot nu se dublează', async () => {
    const id = randomUUID();
    const payload = { templateId: ctx.template.id, siteId: ctx.site.id };
    await send('ana', 'telefon-1', op('CREATE_INSPECTION', id, payload));
    const res = await send('ana', 'telefon-1', op('CREATE_INSPECTION', id, payload));
    expect(res.body.results[0]).toMatchObject({ status: 'APPLIED', version: 1 });
  });

  test('un operationId refolosit cu alt conținut este refuzat', async () => {
    const { id } = await ctx.assign();
    const first = op('SAVE_DRAFT', id, { notes: 'a' }, 1);
    await send('ana', 'telefon-1', first);
    const res = await send('ana', 'telefon-1', { ...first, payload: { notes: 'b' } });
    expect(res.body.results[0].error.code).toBe('OPERATION_ID_REUSED');
    expect((await as('ana').get(`/inspections/${id}`)).body.notes).toBe('a');
  });
});

describe('OFF: conflicte', () => {
  test('câmpuri diferite, editate pe două dispozitive, se îmbină', async () => {
    const { id } = await ctx.assign();
    await send('ana', 'telefon-1', op('SAVE_DRAFT', id, answer('safe', true), 1));
    const res = await send('ana', 'tableta-1', op('SAVE_DRAFT', id, answer('temp', 3), 1));
    expect(statuses(res)).toEqual(['APPLIED']);
    expect(res.body.inspections[0].answers).toHaveLength(2);
  });

  test('același câmp: conflict, nimic nu se aplică și ce urmează așteaptă', async () => {
    const { id } = await ctx.assign();
    await send('ana', 'telefon-1', op('SAVE_DRAFT', id, answer('safe', true), 1));
    const queue = [
      op('SAVE_DRAFT', id, { notes: 'de pe tabletă', ...answer('safe', false) }, 1),
      op('SUBMIT', id, {}, 1)
    ];
    const res = await send('ana', 'tableta-1', ...queue);
    expect(statuses(res)).toEqual(['CONFLICT', 'SKIPPED']);
    const { details } = res.body.results[0].error;
    expect(details.version).toBe(2);
    expect(details.conflicts).toEqual([expect.objectContaining({
      field: `answer:${ctx.items.safe.id}`, value: { value: false, note: '' }, serverValue: { value: true, note: '' }
    })]);
    expect(res.body.inspections[0]).toMatchObject({ notes: '', version: 2 });
    // Retransmiterea dă același răspuns; SKIPPED nu a fost memorat.
    expect(statuses(await send('ana', 'tableta-1', ...queue))).toEqual(['CONFLICT', 'SKIPPED']);
    expect(await ctx.db.SyncOperation.count({ where: { operationId: queue[1].operationId } })).toBe(0);
  });

  test('aceeași valoare pe ambele dispozitive nu este conflict', async () => {
    const { id } = await ctx.assign();
    await send('ana', 'telefon-1', op('SAVE_DRAFT', id, answer('safe', true), 1));
    const res = await send('ana', 'tableta-1', op('SAVE_DRAFT', id, answer('safe', true), 1));
    expect(res.body.results[0]).toMatchObject({ status: 'APPLIED', version: 2 });
  });

  test('modificările succesive ale aceluiași dispozitiv nu intră în conflict între ele', async () => {
    const { id } = await ctx.assign();
    const drafts = [true, false, true].map((v) => op('SAVE_DRAFT', id, answer('safe', v), 1));
    await send('ana', 'telefon-1', drafts[0]); // sincronizare întreruptă după prima operație
    expect(statuses(await send('ana', 'telefon-1', ...drafts))).toEqual(['APPLIED', 'APPLIED', 'APPLIED']);
  });

  test('nu trimite spre aprobare modificări pe care dispozitivul nu le-a văzut', async () => {
    const { id } = await ctx.assign();
    await send('ana', 'telefon-1', op('SAVE_DRAFT', id, { answers: ctx.fullAnswers() }, 1));
    expect(statuses(await send('ana', 'tableta-1', op('SUBMIT', id, {}, 1)))).toEqual(['CONFLICT']);
    expect(statuses(await send('ana', 'tableta-1', op('SUBMIT', id, {}, 2)))).toEqual(['APPLIED']);
  });

  test('anularea făcută de manager cât timp inspectorul era offline', async () => {
    const { id } = await ctx.assign();
    await as('manager').post(`/inspections/${id}/transitions`).send({ action: 'cancel', baseVersion: 1, reason: 'Închis' });
    const res = await send('ana', 'telefon-1', op('SAVE_DRAFT', id, { notes: 'x' }, 1));
    expect(res.body.results[0]).toMatchObject({ status: 'REJECTED', error: { code: 'INVALID_STATE' } });
    expect(res.body.inspections[0].status).toBe('CANCELLED');
  });

  test('20 de scrieri simultane pe aceeași inspecție păstrează versiunile consecutive', async () => {
    const { id } = await ctx.assign();
    await Promise.all(Array.from({ length: 20 }, (_, i) =>
      send('ana', 'telefon-1', op('SAVE_DRAFT', id, { notes: `nota ${i}` }, 1))));
    const events = await ctx.db.InspectionEvent.findAll({ where: { inspectionId: id }, order: ['version'] });
    expect(events.map((e) => e.version)).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
  });
});

describe('OFF: confidențialitate și validare', () => {
  test('alt inspector nu poate modifica și nici vedea inspecția prin sincronizare', async () => {
    const { id } = await ctx.assign('ana');
    const res = await send('dan', 'telefon-dan', op('SAVE_DRAFT', id, { notes: 'x' }, 1));
    expect(res.body.results[0].error.code).toBe('NOT_FOUND');
    expect(res.body.inspections).toEqual([]);
    const steal = await send('dan', 'telefon-dan', op('CREATE_INSPECTION', id, { templateId: ctx.template.id, siteId: ctx.site.id }));
    expect(steal.body.results[0].error.code).toBe('ID_UNAVAILABLE');
    expect(steal.body.inspections).toEqual([]);
  });
  test('datele pentru offline conțin doar inspecțiile proprii', async () => {
    await ctx.assign('dan');
    const { body } = await as('dan').get('/sync/snapshot');
    expect(body.inspections.length).toBeGreaterThan(0);
    expect(body.inspections.every((i) => i.inspector.id === ctx.users.dan.id)).toBe(true);
    expect(body.templates[0].items).toHaveLength(4);
    expect((await as('manager').get('/sync/snapshot')).status).toBe(403);
    expect((await as('manager').post('/sync').send({ operations: [op('SUBMIT', randomUUID())] })).status).toBe(403);
  });
  test('o operație invalidă nu blochează restul cozii', async () => {
    const [a, b] = [await ctx.assign(), await ctx.assign()];
    const res = await send('ana', 'telefon-1',
      op('SAVE_DRAFT', a.id, answer('temp', 'cald'), 1), op('DELETE_ALL', randomUUID()), op('SAVE_DRAFT', b.id, answer('temp', 4), 1));
    expect(statuses(res)).toEqual(['REJECTED', 'REJECTED', 'APPLIED']);
    expect((await as('ana').post('/sync').send({ operations: [] })).status).toBe(400);
  });
  test('fotografia adăugată de același dispozitiv nu blochează trimiterea', async () => {
    const { id } = await ctx.assign();
    await send('ana', 'telefon-1', op('SAVE_DRAFT', id, { answers: ctx.fullAnswers() }, 1));
    await as('ana', 'telefon-1').put(`/inspections/${id}/photos/${randomUUID()}`).type('image/png').send(PNG);
    expect(statuses(await send('ana', 'telefon-1', op('SUBMIT', id, {}, 1)))).toEqual(['APPLIED']);
  });
});

describe('OFF: client offline, reîncărcare și restart', () => {
  const newClient = (name, url) => new OfflineClient(path.join(ctx.dir, `${name}.json`), url);

  test('lucrează offline, supraviețuiește reîncărcării, răspunsului pierdut și restartului serverului', async () => {
    const assigned = await ctx.assign('ana');
    let server = await listen(ctx.app);
    let client = newClient('telefon', server.url);
    await client.login('ana@test.ro', PASSWORD);
    await client.pull();

    client.online = false;
    client.saveDraft(assigned.id, { answers: ctx.fullAnswers() });
    const created = client.create(ctx.template.id, ctx.site.id);
    client.saveDraft(created, { answers: ctx.fullAnswers(), notes: 'creată offline' });
    client.submit(created);
    await expect(client.sync()).rejects.toThrow('OFFLINE');

    client = newClient('telefon', server.url); // reîncărcarea paginii: stare citită de pe disc
    expect(client.state.queue).toHaveLength(4);

    // Serverul procesează tot, dar răspunsul se pierde.
    await expect(client.sync({ 'X-Simulate-Network': 'drop-response' })).rejects.toThrow();
    expect(client.state.queue).toHaveLength(4);

    // Restart de server, cu aceeași bază de date.
    await server.close();
    const db = await openDatabase(ctx.dbFile);
    server = await listen(createApp(db, ctx.config));
    client = newClient('telefon', server.url);
    const results = await client.sync();
    expect(results.map((r) => [r.status, r.duplicate])).toEqual(Array(4).fill(['APPLIED', true]));
    expect(client.state.queue).toHaveLength(0);
    expect(client.state.inspections[created]).toMatchObject({ status: 'SUBMITTED', version: 3 });
    expect(await db.InspectionEvent.count({ where: { inspectionId: created } })).toBe(3);
    await server.close();
    await db.close();
  });

  test.each([['mine', false], ['server', true]])('rezolvarea conflictului cu varianta „%s”', async (choice, expected) => {
    const { id } = await ctx.assign('ana');
    const server = await listen(ctx.app);
    const [phone, tablet] = [newClient(`p-${choice}`, server.url), newClient(`t-${choice}`, server.url)];
    for (const client of [phone, tablet]) { await client.login('ana@test.ro', PASSWORD); await client.pull(); }
    phone.saveDraft(id, { answers: ctx.fullAnswers() });
    tablet.saveDraft(id, { notes: 'tabletă', ...answer('safe', false) });
    tablet.submit(id);
    await phone.sync();
    await tablet.sync();
    expect(await tablet.sync()).toEqual([]); // blocat până decide utilizatorul

    tablet.resolve(tablet.state.issues[0].operation.operationId, choice);
    expect((await tablet.sync()).map((r) => r.status)).toEqual(['APPLIED', 'APPLIED']);
    const { body } = await as('ana').get(`/inspections/${id}`);
    expect(body).toMatchObject({ status: 'SUBMITTED', notes: 'tabletă' });
    expect(body.answers.find((a) => a.itemId === ctx.items.safe.id).value).toBe(expected);
    await server.close();
  });

  test('rezolvarea unui câmp nu suprascrie pe tăcute alt câmp, dintr-o ciornă ulterioară', async () => {
    const { id } = await ctx.assign('ana');
    const server = await listen(ctx.app);
    const [phone, tablet] = [newClient('p-tacut', server.url), newClient('t-tacut', server.url)];
    for (const client of [phone, tablet]) { await client.login('ana@test.ro', PASSWORD); await client.pull(); }
    phone.saveDraft(id, { answers: [...answer('safe', true).answers, ...answer('temp', 5).answers] });
    await phone.sync();
    tablet.saveDraft(id, answer('safe', false));
    tablet.saveDraft(id, answer('temp', 1));
    await tablet.sync();
    tablet.resolve(tablet.state.issues[0].operation.operationId, 'mine');
    expect((await tablet.sync()).map((r) => r.status)).toEqual(['APPLIED', 'CONFLICT']);
    const { body } = await as('ana').get(`/inspections/${id}`);
    expect(body.answers.map((a) => a.value)).toEqual([false, 5]);
    await server.close();
  });

  test('un token emis acum 11 ore este încă bun la revenirea online', async () => {
    const token = jwt.sign({ iat: Math.floor(Date.now() / 1000) - 11 * 3600 }, ctx.config.jwtSecret, {
      subject: String(ctx.users.ana.id), expiresIn: ctx.config.jwtExpiresIn
    });
    const res = await as('ana').get('/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });
});
