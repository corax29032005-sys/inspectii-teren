import { INSPECTOR, MANAGER, choose, expect, login, question, test } from './app.js';

test('fluxul complet: asignare, completare, respingere, corectare, aprobare, livrare cu erori', async ({ app, browser, page }) => {
  await login(page, app, MANAGER);
  await page.getByRole('link', { name: 'Asignează' }).click();
  await expect(page.getByRole('heading', { name: 'Asignează o inspecție' })).toBeVisible();
  await page.getByLabel('Inspector').selectOption({ label: 'Ana Exemplu' });
  await page.getByLabel('Locația').selectOption({ label: 'Punct de lucru 7, Cluj-Napoca' });
  await page.getByLabel('Șablon').selectOption({ label: 'Igienă în spații alimentare' });
  await page.getByRole('button', { name: 'Asignează' }).click();
  await expect(page.getByRole('heading', { name: 'Punct de lucru 7' })).toBeVisible();
  const address = page.url();

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await login(phone, app, INSPECTOR);
  await phone.goto(address);
  await question(phone, 'Temperatura din frigider').getByRole('textbox').fill('7,5');
  await expect(phone.getByText('În afara limitei: între 0 și 5.')).toBeVisible();
  await choose(phone, 'Suprafețele de lucru sunt curate?', 'Da');
  await choose(phone, 'Starea generală', 'Bună');
  await choose(phone, 'Alimentele sunt etichetate?', 'Da');
  await phone.getByRole('button', { name: 'Trimite spre verificare' }).click();
  await expect(phone.getByText('Inspecția a ajuns la manager.')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Respinge' }).click();
  await page.getByLabel('Ce trebuie corectat').fill('Repetă măsurarea temperaturii.');
  await page.getByRole('dialog').getByRole('button', { name: 'Respinge' }).click();
  await expect(page.getByText('De refăcut').first()).toBeVisible();

  await phone.getByRole('button', { name: 'Sincronizează' }).click();
  await expect(phone.getByText('Repetă măsurarea temperaturii.')).toBeVisible();
  await question(phone, 'Temperatura din frigider').getByRole('textbox').fill('4');
  await phone.getByRole('button', { name: 'Trimite spre verificare' }).click();
  await expect(phone.getByText('Inspecția a ajuns la manager.')).toBeVisible();
  await context.close();

  const state = async () => (await fetch(`${app.simulator}/_sim/state`)).json();
  await expect.poll(async () => (await state()).reports.length).toBe(5); // livrările din seed
  // Registrul extern: salvează fără să răspundă, apoi 500, apoi 429, apoi răspunde (pachetul EXT).
  await fetch(`${app.simulator}/_sim/scenario`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ steps: ['timeout_after_save', 'error', 'rate_limit', 'ok'] }) });
  await page.reload();
  await page.getByRole('button', { name: 'Aprobă' }).click();
  await expect(page.getByText('Livrat', { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('4 încercări.')).toBeVisible();
  expect((await state()).reports).toHaveLength(6);
});

test('filtrele, ordinea și paginarea stau în adresă', async ({ app, page }) => {
  await login(page, app, MANAGER);
  await expect(page.getByText('Pagina 1 din 2, 40 de inspecții')).toBeVisible();
  await page.getByRole('button', { name: 'Înainte' }).click();
  await expect(page.getByText('Pagina 2 din 2')).toBeVisible();
  await page.getByLabel('Stare').selectOption({ label: 'Trimisă' });
  await expect(page.getByText('Pagina 1 din 1, 5 inspecții')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Stare')).toHaveValue('SUBMITTED');
  await page.getByRole('searchbox', { name: 'Locație' }).fill('nu există');
  await expect(page.getByText('Nicio inspecție nu corespunde filtrelor')).toBeVisible();
});

test('inspectorul nu ajunge la ecranele managerului și nici la inspecțiile altuia', async ({ app, page }) => {
  const users = await app.api(MANAGER, 'GET', '/users');
  const other = users.find((u) => u.email === 'inspector2@exemplu.ro').id;
  const [foreign] = (await app.api(MANAGER, 'GET', `/inspections?inspectorId=${other}`)).items;
  await login(page, app, INSPECTOR);
  await expect(page.getByRole('link', { name: 'Utilizatori' })).toHaveCount(0);
  await page.goto(`${app.url}/utilizatori`);
  await expect(page.getByText('Pagina nu există')).toBeVisible();
  await page.goto(`${app.url}/inspectii/${foreign.id}`);
  await expect(page.getByText('Inspecția nu există')).toBeVisible();
});

test('șabloane: creare, folosire și protecția celor folosite', async ({ app, page }) => {
  await login(page, app, MANAGER);
  await page.getByRole('link', { name: 'Șabloane' }).click();
  await page.getByRole('link', { name: 'Igienă în spații alimentare' }).click();
  await page.getByLabel('Nume').fill('Igienă, varianta 2');
  await page.getByRole('button', { name: 'Salvează șablonul' }).click();
  await page.getByRole('button', { name: 'Salvează ca șablon nou' }).click();
  await expect(page.getByRole('link', { name: 'Igienă, varianta 2' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Igienă în spații alimentare' })).toBeVisible();
});
