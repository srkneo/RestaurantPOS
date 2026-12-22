import { test, expect, type Browser, type Page } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, scan, hold, sell, type Shop } from './support/grocery';

// P6-02b (Mahesh, 15 Dec 2026): manager PIN for taking things off a grocery bill (GVOD-01 to GVOD-06). When the owner
// switches the rule on, a cashier needs a manager's PIN to take an item off, clear a bill or delete a held bill; every
// removal is written down and shows on the reports with who allowed it.

type Staff = { email: string; password: string };
const SALT = '8901000000019';
const BUTTER = '8901000000026';
const PIN_LABEL = 'Manager PIN';

async function staffPage(browser: Browser, staff: Staff) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, staff.email, staff.password);
  return page;
}
async function ruleOn(shop: Shop, on = true) {
  await ok(await shop.api.put('/api/retail/settings', { data: { voidPinRequired: on } }));
}
async function counter(page: Page) {
  await page.goto('/retail/billing');
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeVisible({ timeout: 10_000 });
}
async function allow(page: Page, pin: string, reason?: string) {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(PIN_LABEL).fill(pin);
  if (reason) await dialog.getByLabel('Reason (optional)').fill(reason);
  await dialog.getByRole('button', { name: 'Allow' }).click();
  return dialog;
}
const voidBody = (extra: Record<string, unknown>) => ({ kind: 'bill', lines: 2, amount: 81, ...extra });

test.describe('Grocery manager PIN', () => {
  test('GVOD-01 the owner switches the rule on; a cashier needs a manager PIN to take an item off', async ({ browser, page }) => {
    const shop = await groceryShop('Void Kirana');
    const cashier = await staffOf(shop, 'cashier');
    await staffOf(shop, 'manager');
    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/shifts');
    const rule = page.getByLabel('A cashier needs a manager PIN to take an item off, clear a bill or remove a held bill');
    await expect(rule).not.toBeChecked({ timeout: 10_000 });
    await rule.click();
    await expect(page.getByText('Cashiers now need a manager PIN to take things off a bill.')).toBeVisible();

    const till = await staffPage(browser, cashier);
    await counter(till);
    await scan(till, SALT);
    await scan(till, BUTTER);
    await expect(till.getByTestId(`retail-line-${shop.p.butter.id}`)).toBeVisible();
    await till.getByRole('button', { name: 'Remove Butter 100 g' }).click();
    await expect(till.getByRole('dialog')).toContainText('Manager PIN to take off Butter 100 g');

    // Negative: a wrong PIN keeps the item on the bill.
    const dialog = await allow(till, '9999');
    await expect(dialog.getByRole('alert')).toHaveText('Wrong manager PIN.');
    await expect(till.getByTestId(`retail-line-${shop.p.butter.id}`)).toBeVisible();

    await allow(till, '1234', 'Customer changed mind');
    await expect(till.getByText(/Done\. Allowed by .*manager/)).toBeVisible();
    await expect(till.getByTestId(`retail-line-${shop.p.butter.id}`)).toHaveCount(0);
    await expect(till.getByTestId(`retail-line-${shop.p.salt.id}`)).toBeVisible();

    const rows = await ok(await shop.api.get('/api/retail/voids'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'line', name: 'Butter 100 g', quantity: 1, amount: 56, reason: 'Customer changed mind' });
    expect(rows[0].approvedBy).toMatch(/manager/);
  });

  test('GVOD-02 clearing a bill and deleting a held bill need the PIN too', async ({ browser }) => {
    const shop = await groceryShop('Void Clear');
    const cashier = await staffOf(shop, 'cashier');
    await staffOf(shop, 'manager');
    await ruleOn(shop);
    const api = await apiAs(cashier.email, cashier.password);
    const held = await hold(api, [[shop.p.salt, 1], [shop.p.butter, 1]], { holdName: 'Aunty' });

    const till = await staffPage(browser, cashier);
    await counter(till);
    await scan(till, SALT);
    await till.getByRole('button', { name: 'Clear bill' }).click();
    await expect(till.getByRole('dialog')).toContainText('Manager PIN to clear this bill');
    await allow(till, '1234');
    await expect(till.getByTestId(`retail-line-${shop.p.salt.id}`)).toHaveCount(0);

    // A held bill: the API refuses without the PIN header (negative), the screen asks for it.
    await expectRefused(await api.delete(`/api/retail/sales/${held.id}`), 403, 'A manager PIN is needed for this.');
    await expectRefused(await api.delete(`/api/retail/sales/${held.id}`, { headers: { 'X-Manager-Pin': '0000' } }), 403, 'Wrong manager PIN.');
    await till.getByRole('button', { name: 'Held bills (1)' }).click();
    await till.getByTestId(`retail-held-${held.id}`).getByRole('button', { name: 'Delete' }).click();
    await expect(till.getByRole('dialog')).toContainText('Manager PIN to remove held bill Aunty');
    await allow(till, '1234');
    await expect(till.getByText('Held bill removed.')).toBeVisible();
    expect(await ok(await api.get('/api/retail/sales/held'))).toHaveLength(0);

    const rows: Array<{ kind: string; lines: number; name: string | null }> = await ok(await shop.api.get('/api/retail/voids'));
    expect(rows.map((r) => r.kind).sort()).toEqual(['bill', 'held']);
    expect(rows.find((r) => r.kind === 'held')).toMatchObject({ name: 'Aunty', lines: 2 });
  });

  test('GVOD-03 with the rule off nothing is asked, and a manager never types a PIN', async ({ browser }) => {
    const shop = await groceryShop('Void Off');
    const cashier = await staffOf(shop, 'cashier');
    const manager = await staffOf(shop, 'manager');
    const till = await staffPage(browser, cashier);
    await counter(till);
    await scan(till, SALT);
    await till.getByRole('button', { name: 'Remove Salt 1 kg' }).click();
    await expect(till.getByTestId(`retail-line-${shop.p.salt.id}`)).toHaveCount(0);
    await expect(till.getByRole('dialog')).toHaveCount(0);
    expect(await ok(await shop.api.get('/api/retail/voids'))).toHaveLength(0);

    await ruleOn(shop);
    const desk = await staffPage(browser, manager);
    await counter(desk);
    await scan(desk, SALT);
    await desk.getByRole('button', { name: 'Remove Salt 1 kg' }).click();
    await expect(desk.getByTestId(`retail-line-${shop.p.salt.id}`)).toHaveCount(0);
    await expect(desk.getByRole('dialog')).toHaveCount(0);
    const rows = await ok(await shop.api.get('/api/retail/voids'));
    expect(rows).toHaveLength(1);
    expect(rows[0].approvedBy).toMatch(/manager/);
  });

  test('GVOD-04 the reports show each cashier and what was taken off', async ({ page }) => {
    const shop = await groceryShop('Void Report');
    const cashier = await staffOf(shop, 'cashier');
    await staffOf(shop, 'manager');
    await ruleOn(shop);
    const api = await apiAs(cashier.email, cashier.password);
    await sell(api, [[shop.p.salt, 2]], { cash: 50 });
    await ok(await api.post('/api/retail/voids', { data: { kind: 'line', productId: shop.p.butter.id, quantity: 1, amount: 56, pin: '1234', reason: 'Torn pack' } }));

    const people: Array<{ userId: string | null; bills: number; sales: number; voids: number; voidAmount: number }> = await ok(await shop.api.get('/api/retail/reports/cashiers'));
    const row = people.find((p) => p.userId === cashier.id);
    expect(row).toMatchObject({ bills: 1, sales: 50, voids: 1, voidAmount: 56 });

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/reports');
    await expect(page.getByRole('heading', { name: 'By cashier' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId(`retail-cashier-${cashier.id}`)).toContainText('1 · ₹56.00');
    await expect(page.getByRole('heading', { name: 'Taken off at the counter' })).toBeVisible();
    await expect(page.getByText('Butter 100 g × 1')).toBeVisible();
    await expect(page.getByText('Torn pack')).toBeVisible();
  });

  test('GVOD-05 five wrong PINs lock the PIN for 15 minutes (negative)', async () => {
    const shop = await groceryShop('Void Lock');
    const cashier = await staffOf(shop, 'cashier');
    await staffOf(shop, 'manager');
    await ruleOn(shop);
    const api = await apiAs(cashier.email, cashier.password);
    for (let i = 0; i < 5; i++) await expectRefused(await api.post('/api/retail/voids', { data: voidBody({ pin: '0000' }) }), 403, 'Wrong manager PIN.');
    // Even the right PIN waits now.
    await expectRefused(await api.post('/api/retail/voids', { data: voidBody({ pin: '1234' }) }), 429, 'Too many wrong PINs. Wait 15 minutes and try again.');
  });

  test('GVOD-06 bad requests and who may read the lists (negative)', async () => {
    const shop = await groceryShop('Void Checks');
    const cashier = await staffOf(shop, 'cashier');
    await staffOf(shop, 'manager');
    await ruleOn(shop);
    const api = await apiAs(cashier.email, cashier.password);
    await expectRefused(await api.post('/api/retail/voids', { data: voidBody({ pin: null }) }), 403, 'A manager PIN is needed for this.');
    await expectRefused(await api.post('/api/retail/voids', { data: voidBody({ kind: 'drawer', pin: '1234' }) }), 400, 'Say what was removed: one item or the whole bill.');
    await expectRefused(await api.post('/api/retail/voids', { data: voidBody({ amount: -5, pin: '1234' }) }), 400, 'Send the amount of what was removed (₹0 to ₹10,00,000).');
    await expectRefused(await api.post('/api/retail/voids', { data: { kind: 'line', quantity: 1, amount: 10, pin: '1234' } }), 400, 'Say which item was taken off.');
    await expectRefused(await api.post('/api/retail/voids', { data: { kind: 'line', productId: 999999, quantity: 1, amount: 10, pin: '1234' } }), 404, 'This item was not found.');
    // Only the owner and managers read the lists or change the rule.
    await expectRefused(await api.get('/api/retail/voids'), 403);
    await expectRefused(await api.get('/api/retail/reports/cashiers'), 403);
    await expectRefused(await api.put('/api/retail/settings', { data: { voidPinRequired: false } }), 403);
    await expectRefused(await shop.api.get('/api/retail/voids?from=15-12-2026'), 400, 'Use dates like 2026-12-15.');
  });
});
