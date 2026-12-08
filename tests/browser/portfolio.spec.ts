import { test, expect, devices } from '@playwright/test';
import { dateLabel, localDate, shift, today } from '../../src/lib/time';
import { exampleClient } from '../../src/lib/types';

test('desktop, tablet and mobile layouts, keyboard controls, gallery and group inquiry', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('koje ćete pamtiti');
  await expect(page.getByText('Profesionalna šminka · Portfolio demo', { exact: true })).toBeVisible();
  await expect(page.locator('#usluge article')).toHaveCount(6);
  await expect(page.getByText('4.500 RSD', { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'sr-Latn');
  await expect(page.locator('img[src*="studio.webp"]')).toBeVisible();
  await page.screenshot({ path: info.outputPath('desktop.png'), fullPage: true });

  const gallery = page.getByRole('button', { name: 'Uvećajte fotografiju: Dnevna šminka' });
  await gallery.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#portrait-title')).toHaveText('Večernja šminka');
  await page.keyboard.press('Escape');
  await expect(gallery).toBeFocused();

  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(page.getByRole('navigation', { name: 'Glavna navigacija' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(820);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const menu = page.getByRole('button', { name: 'Meni' });
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('navigation', { name: 'Mobilna navigacija' }).getByRole('link', { name: 'Usluge' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await page.locator('img[src*="studio.webp"]').evaluate(el => parseFloat(getComputedStyle(el).animationDuration))).toBeLessThan(.01);

  await page.screenshot({ path: info.outputPath('mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Pošaljite upit za grupu' }).click();
  const group = page.getByRole('dialog');
  await expect(group.getByLabel('Datum')).toHaveAttribute('max', shift(today(), 365));
  await group.getByLabel('Datum').fill(shift(today(), 7));
  await group.getByLabel('Broj osoba').fill('4');
  await group.getByRole('button', { name: 'Potvrdite probni upit' }).click();
  await expect(group.getByRole('status')).toContainText('Poruka nije poslata');
});

test('a failed availability request and a failed admin load both allow retry', async ({ page }) => {
  await page.goto('/zakazivanje?usluga=dnevna-sminka');
  await expect(page.getByRole('radio', { name: /Dnevna šminka/ })).toBeChecked();
  await page.getByRole('button', { name: 'Nastavite', exact: true }).click();
  const todayButton = page.locator('button[aria-current="date"]');
  const message = 'Kalendar je privremeno nedostupan.';
  await page.route('**/api/booking/slots?**', route => route.fulfill({ status: 503, json: { message } }), { times: 1 });
  await todayButton.click();
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  await todayButton.click();
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  await expect(page.getByText('Za ovaj dan nema slobodnih termina.', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Osvežite termine' }).click();
  await expect(page.locator('[aria-busy="false"]').filter({ has: page.getByRole('heading', { name: /Slobodna vremena za/ }) })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Osvežite termine' })).toHaveCount(0);
  await expect(page.getByText(message, { exact: true })).toHaveCount(0);

  await page.goto('/demo/admin');
  const addBooking = page.getByRole('button', { name: 'Dodajte termin' });
  await expect(addBooking).toBeEnabled();
  await page.route('**/api/demo/panel?**', route => route.fulfill({ status: 503, json: { message } }), { times: 1 });
  await page.getByRole('button', { name: 'Sledeći dan' }).click();
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  await expect(page.getByText('Za ovaj dan nema zapisa.', { exact: true })).toHaveCount(0);
  await expect(addBooking).toBeDisabled();
  await page.getByRole('button', { name: 'Pokušajte ponovo' }).click();
  await expect(addBooking).toBeEnabled();
  await expect(page.getByText(message, { exact: true })).toHaveCount(0);
});

test('touch booking, same browser admin, email previews, scoped changes and unauthenticated private access', async ({ browser, baseURL }, info) => {
  const context = await browser.newContext({ ...devices['iPhone 13'], baseURL });
  const other = await browser.newContext({ baseURL });
  const page = await context.newPage();
  try {
    await page.goto('/');
    await page.getByRole('link', { name: 'Zakažite: Dnevna šminka' }).tap();
    await expect(page.getByRole('radio', { name: /Dnevna šminka/ })).toBeChecked();
    const cookies = await context.cookies();
    expect(cookies.find(cookie => cookie.name === 'avelune_demo')).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
    const catalogue = await (await context.request.get('/api/booking')).json();
    const service = catalogue.services[0];
    let date = '';
    let options: { start: string; end: string }[] = [];
    for (let offset = 1; offset < 9; offset++) {
      date = shift(catalogue.today, offset);
      options = (await (await context.request.get('/api/booking/slots?' + new URLSearchParams({ date, service: service.id }))).json()).slots;
      if (options.length) break;
    }
    expect(options.length).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Nastavite', exact: true }).tap();
    if (localDate(date).month !== localDate(catalogue.today).month) {
      await page.getByRole('button', { name: 'Sledeći mesec' }).tap();
    }
    await page.getByRole('button', { name: dateLabel(date), exact: true }).tap();
    await page.getByRole('button', { name: localDate(options[0].start).toFormat('HH:mm'), exact: true }).tap();
    await page.getByRole('button', { name: 'Nastavite', exact: true }).tap();
    await page.getByRole('button', { name: 'Popunite probnim podacima' }).tap();
    await expect(page.getByLabel('Ime i prezime')).toHaveValue('Mila Primer');
    await page.getByLabel('Ime i prezime').fill('Nina Proba');
    await page.screenshot({ path: info.outputPath('booking-mobile.png'), fullPage: true });
    await page.getByRole('button', { name: 'Potvrdite probnu rezervaciju' }).tap();
    await expect(page.getByRole('heading', { name: 'Probna rezervacija je potvrđena' })).toBeVisible();
    const reference = await page.getByText(/^AVL-[A-F0-9]+$/).innerText();
    await page.getByRole('link', { name: 'Otvorite probni admin panel' }).tap();
    await expect(page.getByText(reference)).toBeVisible();
    const row = page.locator('article').filter({ hasText: reference });
    await row.getByRole('button', { name: 'Pregled mejla' }).tap();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText('Poruka vlasnici · Simulirano')).toBeVisible();
    await expect(modal.getByText('Potvrda klijentkinji · Simulirano')).toBeVisible();
    await modal.getByRole('button', { name: 'Zatvorite' }).tap();
    await page.getByRole('button', { name: 'Nedelja', exact: true }).tap();
    await expect(page.getByText(reference)).toBeVisible();
    await page.screenshot({ path: info.outputPath('admin-mobile.png'), fullPage: true });
    await page.reload();
    await expect(page.getByText(reference)).toBeVisible();

    const second = await other.newPage();
    await second.goto('/demo/admin?datum=' + date);
    await expect(second.getByRole('button', { name: 'Dodajte termin' })).toBeEnabled();
    await expect(second.getByText(reference)).toHaveCount(0);
    await second.getByRole('button', { name: 'Usluge', exact: true }).click();
    await second.getByRole('button', { name: 'Dodajte uslugu' }).click();
    await second.getByLabel('Naziv').fill('Usluga druge sesije');
    await second.getByLabel('Cena (RSD)').fill('5000');
    await second.getByLabel('Trajanje (min)').fill('45');
    await second.getByRole('button', { name: 'Sačuvajte', exact: true }).click();
    await expect(second.getByText('Usluga druge sesije')).toBeVisible();
    await page.getByRole('button', { name: 'Usluge', exact: true }).tap();
    await expect(page.getByText('Usluga druge sesije')).toHaveCount(0);
    await second.getByRole('button', { name: 'Resetujte demo' }).click();
    await second.getByRole('button', { name: 'Potvrdite' }).click();
    await expect(second.getByText('Usluga druge sesije')).toHaveCount(0);
    await page.getByRole('button', { name: 'Termini' }).tap();
    await expect(page.getByText(reference)).toBeVisible();

    await second.goto('/admin');
    await expect(second).toHaveURL(/\/admin\/prijava$/);
    expect((await other.request.get('/api/private/panel?from=' + date + '&to=' + date)).status()).toBe(401);
  } finally {
    await context.close();
    await other.close();
  }
});

test('concurrent HTTP booking and idempotent retry keep the public response free of contact details', async ({ request, baseURL }) => {
  const headers = { origin: new URL(baseURL!).origin };
  expect((await request.post('/api/demo', { headers, data: {} })).ok()).toBeTruthy();
  const catalogue = await (await request.get('/api/booking')).json();
  const service = catalogue.services.at(-1);
  const date = shift(catalogue.today, 10);
  let slots: { start: string; end: string }[] = [];
  for (let i = 0; i < 7; i++) {
    const candidate = shift(date, i);
    slots = (await (await request.get('/api/booking/slots?' + new URLSearchParams({
      date: candidate, service: service.id,
    }))).json()).slots;
    if (slots.length >= 2) break;
  }
  expect(Date.parse(slots[1].start)).toBeLessThan(Date.parse(slots[0].end));
  const requests = slots.slice(0, 2).map(slot => ({
    action: 'book', serviceId: service.id, start: slot.start, price: service.price, duration: service.duration,
    key: crypto.randomUUID(), ...exampleClient,
  }));
  const options = requests.map(data => ({ headers, data }));
  const [first, second] = await Promise.all(options.map(payload => request.post('/api/booking', payload)));
  expect([first.status(), second.status()].sort()).toEqual([200, 409]);
  const successful = first.ok() ? first : second;
  const retry = await request.post('/api/booking', options[first.ok() ? 0 : 1]);
  expect(retry.ok()).toBeTruthy();
  expect(await retry.json()).toEqual(await successful.json());
  expect(await successful.text()).not.toContain(exampleClient.phone);
  expect(await successful.text()).not.toContain(exampleClient.email);
});
