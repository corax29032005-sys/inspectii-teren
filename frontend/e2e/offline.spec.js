import { INSPECTOR, MANAGER, assign, choose, expect, login, question, test } from './app.js';

const MINUTES = Number(process.env.OFFLINE_MINUTES ?? 0);

test('mod avion: creează, completează, reîncarcă pagina, repornește serverul, sincronizează o singură dată', async ({ app, context, page }) => {
  test.setTimeout(60000 + MINUTES * 60000);
  await login(page, app, INSPECTOR);
  const before = (await app.api(MANAGER, 'GET', '/inspections?limit=1')).total;

  // Fără rețea pentru browser și fără server: nimic nu poate răspunde.
  await context.setOffline(true);
  await app.stop();
  await expect(page.getByText('Fără rețea.')).toBeVisible();

  await page.getByRole('link', { name: 'Inspecție nouă' }).click();
  await page.getByLabel('Locația').selectOption({ label: 'Punct de lucru 3, Iași' });
  await page.getByLabel('Ce verifici').selectOption({ label: 'Protecția împotriva incendiilor' });
  await page.getByRole('button', { name: 'Începe inspecția' }).click();
  await choose(page, 'Stingătoarele sunt în termen?', 'Da');
  await choose(page, 'Căile de evacuare sunt libere?', 'Nu');
  await question(page, 'Câte stingătoare există?').getByRole('textbox').fill('4');
  const address = page.url();
  const started = Date.now();
  if (MINUTES) {
    console.log(`Offline de la ${new Date(started).toISOString()}`);
    await new Promise((resolve) => { setTimeout(resolve, MINUTES * 60000); });
    console.log(`Reîncărcare la ${new Date().toISOString()}, după ${((Date.now() - started) / 60000).toFixed(1)} minute offline`);
  }

  // Reîncărcare completă, tot fără rețea: pagina vine din service worker, datele din IndexedDB.
  await page.reload();
  expect(page.url()).toBe(address);
  await expect(question(page, 'Căile de evacuare sunt libere?').getByLabel('Nu')).toBeChecked();
  await expect(question(page, 'Câte stingătoare există?').getByRole('textbox')).toHaveValue('4');

  // Trimiterea incompletă este oprită pe dispozitiv.
  await page.getByRole('button', { name: 'Trimite spre verificare' }).click();
  await expect(page.getByText('Răspunde la această întrebare ca să poți trimite.')).toBeVisible();
  await choose(page, 'Iluminatul de urgență funcționează?', 'Da');
  await page.getByLabel('Observații generale').fill('Completată în subsol, fără semnal.');
  await page.getByRole('button', { name: 'Trimite spre verificare' }).click();
  await expect(page.getByText('Inspecția e gata pe dispozitiv')).toBeVisible();

  // Tabul se închide de tot, apoi aplicația se redeschide, încă offline.
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(`${app.url}/sincronizare`);
  await expect(reopened.getByText('Inspecție nouă')).toBeVisible();

  await app.start();
  await context.setOffline(false);
  await expect(reopened.getByText('Totul este trimis.')).toBeVisible({ timeout: 20000 });

  const after = await app.api(MANAGER, 'GET', '/inspections?limit=100');
  expect(after.total).toBe(before + 1);
  const id = address.split('/').at(-1);
  expect(after.items.find((i) => i.id === id)).toMatchObject({ status: 'SUBMITTED', score: 75, criticalIssues: 1, notes: 'Completată în subsol, fără semnal.' });
  if (MINUTES) console.log(`Sincronizat la ${new Date().toISOString()}: o singură inspecție nouă, ${id}`);
});

test('răspuns pierdut: retransmisia nu dublează inspecția', async ({ app, page }) => {
  await login(page, app, INSPECTOR);
  let requests = 0;
  await page.route('**/api/sync', async (route) => {
    requests += 1;
    if (requests > 1) return route.continue();
    await route.fetch(); // serverul procesează cererea...
    return route.abort('connectionreset'); // ...dar răspunsul nu ajunge la telefon
  });
  await page.getByRole('link', { name: 'Inspecție nouă' }).click();
  await page.getByLabel('Locația').selectOption({ index: 1 });
  await page.getByLabel('Ce verifici').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Începe inspecția' }).click();
  await expect(page.getByText('Ai o modificare pe dispozitiv')).toBeVisible();
  await page.getByRole('button', { name: 'Verifică' }).click();
  await expect(page.getByText('Totul este trimis.')).toBeVisible();
  expect(requests).toBe(2);
  const id = page.url().split('/').at(-1);
  expect(await app.api(MANAGER, 'GET', `/inspections/${id}/history`)).toHaveLength(1);
});

test('conflict între telefon și tabletă: inspectorul alege, nimic nu se suprascrie singur', async ({ app, browser }) => {
  const { id } = await assign(app);
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const tabletContext = await browser.newContext();
  const [phone, tablet] = [await phoneContext.newPage(), await tabletContext.newPage()];
  await login(phone, app, INSPECTOR);
  await login(tablet, app, INSPECTOR);
  await phone.goto(`${app.url}/inspectii/${id}`);
  await tablet.goto(`${app.url}/inspectii/${id}`);
  await expect(tablet.getByText('Totul este trimis.')).toBeVisible();

  await tabletContext.setOffline(true);
  await choose(tablet, 'Stingătoarele sunt în termen?', 'Nu');
  await choose(phone, 'Stingătoarele sunt în termen?', 'Da');
  await phone.getByRole('button', { name: 'Trimite acum' }).click();
  await expect(phone.getByText('Totul este trimis.')).toBeVisible();

  await tabletContext.setOffline(false);
  const panel = tablet.getByRole('region', { name: 'Conflict de sincronizare' });
  await expect(panel).toBeVisible();
  const value = async () => (await app.api(INSPECTOR, 'GET', `/inspections/${id}`)).answers[0].value;
  expect(await value()).toBe(true);
  await expect(panel.getByRole('button', { name: 'Păstrează alegerile' })).toBeDisabled();
  await panel.getByLabel(/De pe acest dispozitiv/).check();
  await panel.getByRole('button', { name: 'Păstrează alegerile' }).click();
  await expect(tablet.getByText('Totul este trimis.')).toBeVisible();
  expect(await value()).toBe(false);
  await phoneContext.close();
  await tabletContext.close();
});

test('fotografia făcută offline se vede după reîncărcare și ajunge pe server', async ({ app, context, page }) => {
  const { id } = await assign(app);
  await login(page, app, INSPECTOR);
  await page.goto(`${app.url}/inspectii/${id}`);
  await context.setOffline(true);
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } });
  await page.getByLabel('Adaugă fotografie: Stingătoarele sunt în termen?').setInputFiles({ name: 'poza.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByAltText('Stingătoarele sunt în termen?, fotografia 1')).toBeVisible();
  await page.reload();
  await expect(page.getByAltText('Stingătoarele sunt în termen?, fotografia 1')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('Totul este trimis.')).toBeVisible({ timeout: 15000 });
  const saved = await app.api(MANAGER, 'GET', `/inspections/${id}`);
  expect(saved.photos).toMatchObject([{ mime: 'image/jpeg' }]);
});

test('sesiune expirată pe teren: datele rămân și pleacă după autentificare', async ({ app, page }) => {
  const { id } = await assign(app);
  await login(page, app, INSPECTOR);
  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('inspectii-sesiune'));
    localStorage.setItem('inspectii-sesiune', JSON.stringify({ ...session, token: 'expirat' }));
  });
  await page.goto(`${app.url}/inspectii/${id}`);
  await choose(page, 'Căile de evacuare sunt libere?', 'Da');
  await expect(page.getByText('Sesiunea a expirat. Ai o modificare pe dispozitiv')).toBeVisible();
  await page.getByRole('link', { name: 'Autentifică-te' }).click();
  await page.getByLabel('Parolă').fill('Inspectii2026!');
  await page.getByRole('button', { name: 'Intră în cont' }).click();
  await expect(page.getByText('Totul este trimis.')).toBeVisible();
  expect((await app.api(INSPECTOR, 'GET', `/inspections/${id}`)).answers[0].value).toBe(true);
});

test('memorie plină pe dispozitiv: anunță, păstrează textul scris și îl salvează când se eliberează spațiu', async ({ app, page }) => {
  const { id } = await assign(app);
  await login(page, app, INSPECTOR);
  await page.goto(`${app.url}/inspectii/${id}`);
  const answer = question(page, 'Căile de evacuare sunt libere?').getByRole('radio', { name: 'Nu', exact: true });
  await expect(answer).toBeVisible();
  await page.evaluate(() => {
    const { add, put } = IDBObjectStore.prototype;
    const full = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
    Object.assign(IDBObjectStore.prototype, { add: full, put: full });
    window.freeSpace = () => Object.assign(IDBObjectStore.prototype, { add, put });
  });
  await answer.click();
  await expect(page.getByText('deci modificarea nu s-a salvat')).toBeInViewport();
  await expect(page.getByText('Ultima modificare nu este salvată')).toBeVisible();
  await expect(answer).not.toBeChecked();
  const notes = page.getByLabel('Observații generale');
  await notes.fill('Text important.');
  await notes.blur();
  await page.getByRole('button', { name: 'Trimite spre verificare' }).click();
  await expect(notes).toHaveValue('Text important.');

  await page.evaluate(() => window.freeSpace());
  await expect(page.getByText('deci modificarea nu s-a salvat')).toBeHidden({ timeout: 15000 });
  await page.reload();
  await expect(page.getByLabel('Observații generale')).toHaveValue('Text important.');
  await expect(question(page, 'Căile de evacuare sunt libere?').getByRole('radio', { name: 'Nu', exact: true })).not.toBeChecked();
});
