import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { PASSWORD, PNG, createContext } from '../helpers/setup.js';

let ctx; let as;
beforeAll(async () => { ctx = await createContext(); as = ctx.as; });
afterAll(() => ctx.close());

describe('Autentificare', () => {
  test('răspunde la fel pentru parolă greșită și cont inexistent', async () => {
    const wrong = await request(ctx.app).post('/api/auth/login').send({ email: 'ana@test.ro', password: 'gresit' });
    const unknown = await request(ctx.app).post('/api/auth/login').send({ email: 'nimeni@test.ro', password: 'gresit' });
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });
  test('cere un token valid', async () => {
    expect((await request(ctx.app).get('/api/inspections')).status).toBe(401);
    expect((await request(ctx.app).get('/api/inspections').set('Authorization', 'Bearer fals')).status).toBe(401);
  });
  test('nu expune hash-ul parolei', async () => {
    const me = await as('ana').get('/auth/me');
    const users = await as('manager').get('/users');
    expect(JSON.stringify([me.body, users.body])).not.toMatch(/hash|\$2[aby]\$/i);
  });
  test('limitează încercările greșite', async () => {
    const other = await createContext({ LOGIN_LIMIT: '2' });
    const attempt = () => request(other.app).post('/api/auth/login').send({ email: 'ana@test.ro', password: 'gresit' });
    await attempt(); await attempt();
    expect((await attempt()).body.error.code).toBe('TOO_MANY_ATTEMPTS');
    await other.close();
  });
  test('dezactivarea contului are efect imediat, chiar cu token valid', async () => {
    const created = await as('manager').post('/users')
      .send({ name: 'Temporar', email: 'Temp@test.ro', password: PASSWORD, role: 'INSPECTOR' });
    expect(created.status).toBe(201);
    const login = await request(ctx.app).post('/api/auth/login').send({ email: 'temp@test.ro', password: PASSWORD });
    const me = () => request(ctx.app).get('/api/auth/me').set('Authorization', `Bearer ${login.body.token}`);
    expect((await me()).status).toBe(200);
    await as('manager').patch(`/users/${created.body.id}`).send({ active: false });
    expect((await me()).status).toBe(401);
  });
  test('e-mail duplicat și propriul cont', async () => {
    const dup = await as('manager').post('/users').send({ name: 'X', email: 'ana@test.ro', password: PASSWORD, role: 'INSPECTOR' });
    expect(dup.status).toBe(409);
    expect((await as('manager').patch(`/users/${ctx.users.manager.id}`).send({ active: false })).status).toBe(422);
    expect((await as('manager').patch('/users/99999').send({ active: false })).status).toBe(404);
  });
});

describe('Permisiuni', () => {
  test('inspectorul nu poate folosi operațiile managerului', async () => {
    const { id } = await ctx.assign('ana');
    const site = { name: 'a', address: 'b', city: 'c' };
    const responses = await Promise.all([
      as('ana').get('/users'), as('ana').get('/reports/summary'), as('ana').post('/sites').send(site),
      as('ana').delete(`/sites/${ctx.site.id}`), as('ana').patch(`/templates/${ctx.template.id}`).send({ active: false }),
      as('ana').patch(`/inspections/${id}/assignment`).send({ baseVersion: 1, dueDate: null }),
      as('ana').post(`/inspections/${id}/transitions`).send({ action: 'cancel', baseVersion: 1, reason: 'x' }),
      as('ana').get(`/inspections/${id}/delivery`)
    ]);
    expect(responses.map((r) => r.status)).toEqual(Array(8).fill(403));
  });
  test('managerul nu poate completa în locul inspectorului', async () => {
    const { id } = await ctx.assign('ana');
    expect((await as('manager').patch(`/inspections/${id}`).send({ baseVersion: 1, notes: 'x' })).status).toBe(403);
    expect((await as('manager').put(`/inspections/${id}/photos/${randomUUID()}`).type('image/png').send(PNG)).status).toBe(403);
  });
  test('inspecția altui inspector arată ca una inexistentă, pe toate rutele', async () => {
    const { id } = await ctx.assign('ana');
    const photo = randomUUID();
    await as('ana').put(`/inspections/${id}/photos/${photo}`).type('image/png').send(PNG);
    const responses = await Promise.all([
      as('dan').get(`/inspections/${id}`), as('dan').get(`/inspections/${id}/history`),
      as('dan').patch(`/inspections/${id}`).send({ baseVersion: 1, notes: 'furt' }),
      as('dan').post(`/inspections/${id}/transitions`).send({ action: 'submit', baseVersion: 1 }),
      as('dan').get(`/inspections/${id}/photos/${photo}`), as('dan').delete(`/inspections/${id}/photos/${photo}`),
      as('dan').put(`/inspections/${id}/photos/${randomUUID()}`).type('image/png').send(PNG)
    ]);
    expect(responses.map((r) => r.status)).toEqual(Array(7).fill(404));
  });
  test('filtrul inspectorId nu scoate la iveală inspecțiile altora', async () => {
    await ctx.assign('ana');
    const res = await as('dan').get(`/inspections?inspectorId=${ctx.users.ana.id}`);
    expect(res.body.items.every((i) => i.inspector.id === ctx.users.dan.id)).toBe(true);
  });
  test('inspectorul nu poate crea inspecții pentru altcineva', async () => {
    const body = { templateId: ctx.template.id, siteId: ctx.site.id };
    expect((await as('ana').post('/inspections').send({ ...body, inspectorId: ctx.users.dan.id })).status).toBe(403);
    const own = await as('ana').post('/inspections').send(body);
    expect(own.status).toBe(201);
    expect(own.body.inspector.name).toBe('Ana');
  });
});

describe('Ciclul unei inspecții', () => {
  test('asignare, completare, trimitere, respingere, corectare, aprobare', async () => {
    const { id } = await ctx.assign('ana', { dueDate: '2027-01-15' });
    const incomplete = await as('ana').patch(`/inspections/${id}`)
      .send({ baseVersion: 1, answers: [{ itemId: ctx.items.safe.id, value: false, note: 'ușă blocată' }] });
    expect(incomplete.body).toMatchObject({ status: 'IN_PROGRESS', version: 2 });

    const early = await as('ana').post(`/inspections/${id}/transitions`).send({ action: 'submit', baseVersion: 2 });
    expect(early.status).toBe(422);
    expect(early.body.error.details).toHaveLength(2);

    await as('ana').patch(`/inspections/${id}`).send({ baseVersion: 2, answers: ctx.fullAnswers().slice(1) });
    const sent = await as('ana').post(`/inspections/${id}/transitions`).send({ action: 'submit', baseVersion: 3 });
    expect(sent.body).toMatchObject({ status: 'SUBMITTED', score: 50, criticalIssues: 1 });
    expect((await as('ana').patch(`/inspections/${id}`).send({ baseVersion: 4, notes: 'târziu' })).status).toBe(409);

    const noReason = await as('manager').post(`/inspections/${id}/transitions`).send({ action: 'reject', baseVersion: 4 });
    expect(noReason.status).toBe(400);
    await as('manager').post(`/inspections/${id}/transitions`).send({ action: 'reject', baseVersion: 4, reason: 'Reverifică.' });
    const fixed = await as('ana').patch(`/inspections/${id}`)
      .send({ baseVersion: 5, answers: [{ itemId: ctx.items.safe.id, value: true }] });
    expect(fixed.body.status).toBe('IN_PROGRESS');
    expect(fixed.body.answers.find((a) => a.itemId === ctx.items.safe.id).note).toBe('ușă blocată');
    await as('ana').post(`/inspections/${id}/transitions`).send({ action: 'submit', baseVersion: 6 });
    const stale = await as('manager').post(`/inspections/${id}/transitions`).send({ action: 'approve', baseVersion: 6 });
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    const approved = await as('manager').post(`/inspections/${id}/transitions`).send({ action: 'approve', baseVersion: 7 });
    expect(approved.body).toMatchObject({ status: 'APPROVED', score: 100, reviewReason: null });

    const history = await as('ana').get(`/inspections/${id}/history`);
    expect(history.body.map((e) => e.type)).toEqual(
      ['CREATED', 'DRAFT_SAVED', 'DRAFT_SAVED', 'SUBMITTED', 'REJECTED', 'DRAFT_SAVED', 'SUBMITTED', 'APPROVED']);
    expect(history.body.map((e) => e.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test('20 de aprobări simultane: una reușește și se creează o singură livrare', async () => {
    const { id, version } = await ctx.submitted();
    const responses = await Promise.all(Array.from({ length: 20 }, () =>
      as('manager').post(`/inspections/${id}/transitions`).send({ action: 'approve', baseVersion: version })));
    expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
    expect(responses.filter((r) => r.status === 409)).toHaveLength(19);
    expect(await ctx.db.Delivery.count({ where: { inspectionId: id } })).toBe(1);
  });

  test('răspunsurile invalide nu se salvează nici parțial', async () => {
    const { id } = await ctx.assign();
    const res = await as('ana').patch(`/inspections/${id}`).send({
      baseVersion: 1, answers: [{ itemId: ctx.items.safe.id, value: true }, { itemId: ctx.items.temp.id, value: 'cald' }, { itemId: 9999, value: 1 }]
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.itemId)).toEqual([ctx.items.temp.id, 9999]);
    expect((await as('ana').get(`/inspections/${id}`)).body).toMatchObject({ version: 1, answers: [], status: 'ASSIGNED' });
  });
  test('refuză întrebări repetate, baseVersion din viitor și un corp gol', async () => {
    const { id } = await ctx.assign();
    const answer = { itemId: ctx.items.safe.id, value: true };
    expect((await as('ana').patch(`/inspections/${id}`).send({ baseVersion: 1, answers: [answer, answer] })).status).toBe(400);
    expect((await as('ana').patch(`/inspections/${id}`).send({ baseVersion: 9, answers: [answer] })).status).toBe(400);
    expect((await as('ana').patch(`/inspections/${id}`).send({ baseVersion: 1 })).status).toBe(400);
  });
  test('realocarea este posibilă doar înainte de începere', async () => {
    const { id } = await ctx.assign('ana');
    const moved = await as('manager').patch(`/inspections/${id}/assignment`).send({ baseVersion: 1, inspectorId: ctx.users.dan.id });
    expect(moved.body.inspector.name).toBe('Dan');
    expect((await as('ana').get(`/inspections/${id}`)).status).toBe(404);
    const url = `/inspections/${id}/assignment`;
    expect((await as('manager').patch(url).send({ baseVersion: 1, dueDate: null })).status).toBe(409);
    expect((await as('manager').patch(url).send({ baseVersion: 2, inspectorId: ctx.users.manager.id })).status).toBe(400);
    await as('dan').patch(`/inspections/${id}`).send({ baseVersion: 2, notes: 'început' });
    expect((await as('manager').patch(url).send({ baseVersion: 3, dueDate: '2027-02-01' })).body.error.code).toBe('INVALID_STATE');
  });
  test('refuză asignări cu date inexistente', async () => {
    const good = { templateId: ctx.template.id, siteId: ctx.site.id, inspectorId: ctx.users.ana.id };
    for (const bad of [{ templateId: 999 }, { siteId: 999 }, { inspectorId: ctx.users.manager.id }, { dueDate: '2027-02-31' }, { id: 'abc' }]) {
      expect((await as('manager').post('/inspections').send({ ...good, ...bad })).status).toBe(400);
    }
  });
});

describe('Listare', () => {
  test('pagini fără suprapuneri, cu total și legături', async () => {
    for (let i = 0; i < 5; i += 1) await ctx.assign('dan', { dueDate: '2027-03-01' });
    const url = '/inspections?dueFrom=2027-03-01&dueTo=2027-03-01&sort=-dueDate&limit=2';
    const pages = [];
    for (const offset of [0, 2, 4]) pages.push(await as('manager').get(`${url}&offset=${offset}`));
    const ids = pages.flatMap((p) => p.body.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(5);
    expect(pages[0].headers['x-total-count']).toBe('5');
    expect(pages[1].headers.link).toMatch(/rel="next".*rel="prev"/);
    expect(pages[2].headers.link).not.toContain('rel="next"');
  });
  test('filtrează după stare și text; refuză sortări necunoscute', async () => {
    const res = await as('manager').get('/inspections?status=APPROVED,CANCELLED&q=Depo');
    expect(res.body.items.every((i) => i.status === 'APPROVED')).toBe(true);
    expect((await as('manager').get('/inspections?q=inexistent')).body.total).toBe(0);
    expect((await as('manager').get('/inspections?sort=passwordHash')).status).toBe(400);
    expect((await as('manager').get('/inspections?limit=1000')).status).toBe(400);
    expect((await as('manager').get("/inspections?q=' OR 1=1 --")).body.total).toBe(0);
  });
});

describe('Fotografii', () => {
  test('retransmiterea nu dublează, iar alt conținut cu același id este refuzat', async () => {
    const { id } = await ctx.assign();
    const url = `/inspections/${id}/photos/${randomUUID()}`;
    const put = (body) => as('ana').put(`${url}?itemId=${ctx.items.safe.id}`).type('image/png').send(body);
    expect((await put(PNG)).status).toBe(201);
    expect((await put(PNG)).status).toBe(200);
    expect((await put(Buffer.concat([PNG, PNG]))).status).toBe(409);
    const detail = await as('ana').get(`/inspections/${id}`);
    expect(detail.body.photos).toHaveLength(1);
    const file = await as('manager').get(url);
    expect(file.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(file.body, PNG)).toBe(0);
    expect((await as('ana').delete(url)).status).toBe(204);
    expect((await as('ana').delete(url)).status).toBe(204);
    expect((await as('ana').get(url)).status).toBe(404);
  });
  test('refuză fișiere care nu sunt imagini, prea mari sau prea multe', async () => {
    const { id } = await ctx.assign();
    const put = (body, query = '') => as('ana').put(`/inspections/${id}/photos/${randomUUID()}${query}`).type('image/png').send(body);
    expect((await put(Buffer.from('<script>'))).status).toBe(415);
    expect((await put(Buffer.concat([PNG, Buffer.alloc(2.1 * 1024 * 1024)]))).status).toBe(413);
    expect((await put(PNG, '?itemId=9999')).status).toBe(400);
    for (let i = 0; i < 10; i += 1) expect((await put(PNG)).status).toBe(201);
    expect((await put(PNG)).body.error.code).toBe('TOO_MANY_PHOTOS');
  });
});

describe('Șabloane și locații', () => {
  const items = [{ text: 'Temperatură', type: 'NUMBER', min: 1, max: 3 }];
  test('un șablon folosit nu se mai modifică, dar se poate dezactiva', async () => {
    const { body } = await as('manager').post('/templates').send({ name: 'Nou', items });
    expect(body.items[0]).toMatchObject({ position: 1, required: true });
    const url = `/templates/${body.id}`;
    const edited = await as('manager').put(url).send({ name: 'Nou 2', items: [...items, { text: 'OK?', type: 'BOOLEAN' }] });
    expect(edited.body.items).toHaveLength(2);
    await as('ana').post('/inspections').send({ templateId: body.id, siteId: ctx.site.id });
    expect((await as('manager').put(url).send({ name: 'Nou 3', items })).body.error.code).toBe('TEMPLATE_IN_USE');
    await as('manager').patch(url).send({ active: false });
    expect((await as('ana').get('/templates')).body.some((t) => t.id === body.id)).toBe(false);
    expect((await as('ana').post('/inspections').send({ templateId: body.id, siteId: ctx.site.id })).status).toBe(400);
  });
  test.each([
    [{ text: 'x', type: 'CHOICE' }], [{ text: 'x', type: 'BOOLEAN', options: ['a', 'b'] }],
    [{ text: 'x', type: 'TEXT', min: 1 }], [{ text: 'x', type: 'NUMBER', min: 5, max: 1 }], [{ text: '', type: 'TEXT' }]
  ])('refuză întrebarea invalidă %j', async (item) => {
    expect((await as('manager').post('/templates').send({ name: 'Greșit', items: [item] })).status).toBe(400);
  });
  test('locații: creare, modificare, ștergere; una folosită nu se șterge', async () => {
    const data = { name: 'Atelier', address: 'Str. 2', city: 'Iași' };
    const { body } = await as('manager').post('/sites').send(data);
    expect((await as('manager').put(`/sites/${body.id}`).send({ ...data, city: 'Cluj' })).body.city).toBe('Cluj');
    expect((await as('manager').delete(`/sites/${body.id}`)).status).toBe(204);
    expect((await as('ana').get(`/sites/${body.id}`)).status).toBe(404);
    await ctx.assign();
    expect((await as('manager').delete(`/sites/${ctx.site.id}`)).body.error.code).toBe('IN_USE');
  });
});

describe('Raport central și erori', () => {
  test('totalurile din raport corespund bazei de date', async () => {
    await ctx.assign('ana', { dueDate: '2020-05-05' });
    await ctx.approved('dan');
    const { body } = await as('manager').get('/reports/summary');
    expect(body.total).toBe(await ctx.db.Inspection.count());
    expect(body.byInspector.reduce((s, r) => s + r.total, 0)).toBe(body.total);
    expect(body.byStatus.APPROVED).toBe(await ctx.db.Inspection.count({ where: { status: 'APPROVED' } }));
    const may = await as('manager').get('/reports/summary?from=2020-05-01&to=2020-05-31');
    expect(may.body).toMatchObject({ total: 1, overdue: 1, deliveries: {} });
  });
  test('erorile au formă uniformă', async () => {
    const json = await as('ana').post('/sync').type('json').send('{stricat');
    expect(json.body.error.code).toBe('INVALID_JSON');
    expect((await as('ana').get('/nimic')).body.error.code).toBe('NOT_FOUND');
    expect((await request(ctx.app).get('/altceva')).status).toBe(404);
    expect((await as('ana', 'x').get('/auth/me')).status).toBe(400);
    expect((await request(ctx.app).get('/api/health')).body).toEqual({ status: 'ok' });
  });
});
