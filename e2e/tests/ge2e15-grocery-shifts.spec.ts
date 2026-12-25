import { test, expect, type Browser, type Page } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, scan, payOnScreen, sell, saleRes, hold, rs, type Shop } from './support/grocery';

// P6-01b (Mahesh, 15 Dec 2026): cashier shifts at the grocery counter (GSHF-01 to GSHF-06). A cashier opens a shift
// with the cash in the drawer, bills, and closes it by counting notes and coins; the owner sees each shift's difference.

const RICE = '8901000000064';
type Staff = { email: string; password: string };

async function staffPage(browser: Browser, staff: Staff) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, staff.email, staff.password);
  return page;
}
async function openShifts(page: Page) {
  await page.goto('/retail/shifts');
  await expect(page.getByRole('heading', { name: 'Shifts', exact: true })).toBeVisible({ timeout: 10_000 });
}
async function openShiftOnScreen(page: Page, cash: string) {
  await page.getByLabel('Cash in the drawer now (₹)').fill(cash);
  await page.getByRole('button', { name: 'Open shift' }).click();
  await expect(page.getByTestId('retail-shift-report')).toContainText('X report (shift open)');
}
// Types the count in the open count dialog: { 500: 2, 100: 4 }.
async function count(page: Page, pieces: Record<number, number>) {
  const dialog = page.getByRole('dialog');
  for (const [value, n] of Object.entries(pieces)) await dialog.getByLabel(`₹${value}`, { exact: true }).fill(String(n));
  return dialog;
}
const lines = (shop: Shop, qty = 1): Array<[typeof shop.p.salt, number]> => [[shop.p.salt, qty]];

test.describe('Grocery shifts', () => {
  test('GSHF-01 a cashier opens a shift, bills, sees the X report and closes with a matching count', async ({ browser }) => {
    const shop = await groceryShop('Shift Kirana');
    const cashier = await staffOf(shop, 'cashier');
    const page = await staffPage(browser, cashier);
    await openShifts(page);
    await expect(page.getByTestId('retail-shift-state')).toHaveText('You have no open shift.');
    await openShiftOnScreen(page, '1000');

    // Rice ₹420 paid with ₹500: ₹420 stays in the drawer. A UPI bill adds nothing to the drawer.
    await page.goto('/retail/billing');
    await expect(page.getByTestId('retail-shift-bar')).toContainText('Your shift is open since');
    await scan(page, RICE);
    await payOnScreen(page, { cash: 500 });
    const api = await apiAs(cashier.email, cashier.password);
    await sell(api, lines(shop, 2), { upi: 50 });

    await openShifts(page);
    await expect(page.getByTestId('retail-shift-bills')).toHaveText('2');
    await expect(page.getByTestId('retail-shift-expected')).toHaveText(rs(1420));
    await page.getByRole('button', { name: 'Close shift' }).click();
    const dialog = await count(page, { 500: 2, 100: 4, 20: 1 });
    await expect(dialog.getByTestId('retail-count-check')).toHaveText('Counted ₹1420.00 · Expected ₹1420.00 · Matches');
    await dialog.getByRole('button', { name: 'Close shift' }).click();
    await expect(page.getByTestId('retail-shift-state')).toHaveText('Your shift is closed. Here is its Z report.');
    await expect(page.getByTestId('retail-shift-report')).toContainText('Z report (shift closed)');
    await expect(page.getByTestId('retail-shift-counted')).toHaveText(rs(1420));
    await expect(page.getByTestId('retail-shift-difference')).toHaveText(rs(0));

    // Negative: nothing left to close; a bill after the close is in no shift.
    await expectRefused(await api.post('/api/retail/shifts/current/close', { data: { counts: {} } }), 404, 'You have no open shift.');
    await sell(api, lines(shop));
    expect((await ok(await api.get('/api/retail/shifts/current'))).shift).toBeNull();
  });

  test('GCASH1 cash in, cash out and an expense from the till change the cash expected', async ({ browser }) => {
    const shop = await groceryShop('Drawer Kirana');
    const page = await staffPage(browser, await staffOf(shop, 'cashier'));
    // Negative: no shift yet, so the till can't pay an expense.
    await page.goto('/expenses');
    await page.getByLabel('Amount').fill('120');
    await page.getByRole('button', { name: 'Save expense' }).click();
    await expect(page.getByRole('alert')).toHaveText('Open a till shift first, or choose paid from elsewhere.');
    await openShifts(page);
    await openShiftOnScreen(page, '500');
    await page.getByRole('button', { name: 'Cash in or out' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Cash in', { exact: true }).click();
    await dialog.getByLabel('Amount').fill('1000');
    await dialog.getByLabel('Reason').fill('Change from the bank');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('retail-shift-expected')).toHaveText(rs(1500));

    await page.goto('/expenses');
    await page.getByLabel('Amount').fill('120');
    await page.getByLabel('Note').fill('Fan');
    await page.getByRole('button', { name: 'Save expense' }).click();
    await expect(page.getByText('Expense of ₹120.00 saved.')).toBeVisible();
    await openShifts(page);
    await expect(page.getByTestId('retail-shift-expected')).toHaveText(rs(1380));
    await expect(page.getByTestId('retail-shift-move')).toHaveCount(2);
  });

  test('GSHF-02 the owner asks for shifts: no shift, no payment; holding still works', async ({ browser, page }) => {
    const shop = await groceryShop('Shift Rule');
    const cashier = await staffOf(shop, 'cashier');
    await signIn(page, shop.email, OWNER_PASSWORD);
    await openShifts(page);
    await page.getByLabel('Cashiers must open a shift before taking payment').click();
    await expect(page.getByText('Cashiers now open a shift before billing.')).toBeVisible();

    const counter = await staffPage(browser, cashier);
    await counter.goto('/retail/billing');
    await expect(counter.getByTestId('retail-shift-needed')).toContainText('Open your shift before taking payment.');
    const api = await apiAs(cashier.email, cashier.password);
    await expectRefused(await saleRes(api, lines(shop), { cash: 25 }), 400, 'Open your shift before taking payment.');
    await hold(api, lines(shop));
    // A cashier can't change the rule (negative).
    await expectRefused(await api.put('/api/retail/settings', { data: { shiftsRequired: false } }), 403);

    await ok(await api.post('/api/retail/shifts/open', { data: { openingCash: 0 } }));
    await sell(api, lines(shop), { cash: 25 });
    const x = (await ok(await api.get('/api/retail/shifts/current'))).shift;
    expect(x.bills).toBe(1);
    expect(x.expectedCash).toBe(25);
    await counter.reload();
    await expect(counter.getByTestId('retail-shift-bar')).toBeVisible({ timeout: 10_000 });
    await expect(counter.getByTestId('retail-shift-needed')).toHaveCount(0);
  });

  test('GSHF-03 a short drawer needs a note, and the owner sees the difference', async ({ browser, page }) => {
    const shop = await groceryShop('Shift Short');
    const cashier = await staffOf(shop, 'cashier');
    const counter = await staffPage(browser, cashier);
    await openShifts(counter);
    await openShiftOnScreen(counter, '500');
    await counter.getByRole('button', { name: 'Close shift' }).click();
    const dialog = await count(counter, { 100: 4, 50: 1, 20: 2 });
    await expect(dialog.getByTestId('retail-count-check')).toHaveText('Counted ₹490.00 · Expected ₹500.00 · Short ₹10.00');
    await dialog.getByRole('button', { name: 'Close shift' }).click();
    await expect(dialog.getByText('The cash does not match. Write a note for the manager.')).toBeVisible();
    // Negative: part pieces are refused on the screen.
    await dialog.getByLabel('₹10', { exact: true }).fill('1.5');
    await expect(dialog.getByTestId('retail-count-check')).toHaveText('Type a whole number of ₹10 pieces (0 to 10000).');
    await dialog.getByLabel('₹10', { exact: true }).fill('');
    await dialog.getByLabel('Note for the manager').fill('Gave ₹10 extra change');
    await dialog.getByRole('button', { name: 'Close shift' }).click();
    await expect(counter.getByTestId('retail-shift-difference')).toHaveText(rs(10));
    await expect(counter.getByTestId('retail-shift-report')).toContainText('Note: Gave ₹10 extra change');

    await signIn(page, shop.email, OWNER_PASSWORD);
    await openShifts(page);
    const row = page.locator('tbody tr').first();
    await expect(row).toContainText('Short ₹10.00');
    await page.getByRole('button', { name: /^Report of / }).first().click();
    await expect(page.getByRole('dialog').getByTestId('retail-shift-report')).toContainText('Z report (shift closed)');

    // A cashier can't list everyone's shifts (negative).
    const api = await apiAs(cashier.email, cashier.password);
    await expectRefused(await api.get('/api/retail/shifts'), 403);
  });

  test('GSHF-04 the manager closes a shift a cashier left open', async ({ browser }) => {
    const shop = await groceryShop('Shift Left');
    const cashier = await staffOf(shop, 'cashier');
    const manager = await staffOf(shop, 'manager');
    const api = await apiAs(cashier.email, cashier.password);
    const opened = await ok(await api.post('/api/retail/shifts/open', { data: { openingCash: 200 } }));
    await sell(api, lines(shop, 4), { cash: 100 });

    const page = await staffPage(browser, manager);
    await openShifts(page);
    await expect(page.getByTestId(`retail-shift-row-${opened.id}`)).toContainText('Open');
    await page.getByRole('button', { name: /^Close shift of / }).click();
    const dialog = await count(page, { 100: 3 });
    await expect(dialog.getByTestId('retail-count-check')).toHaveText('Counted ₹300.00 · Expected ₹300.00 · Matches');
    await dialog.getByRole('button', { name: 'Close shift' }).click();
    await expect(page.getByText(/^Shift of .+ closed\.$/)).toBeVisible();
    await expect(page.getByTestId(`retail-shift-row-${opened.id}`)).toContainText('Matches ₹0.00');

    // Negative: the cashier's shift is closed now; closing again is refused.
    expect((await ok(await api.get('/api/retail/shifts/current'))).shift).toBeNull();
    const managerApi = await apiAs(manager.email, manager.password);
    await expectRefused(await managerApi.post(`/api/retail/shifts/${opened.id}/close`, { data: { counts: { 100: 3 } } }), 409, 'This shift is already closed.');
  });

  test('GSHF-05 opening cash and counts are checked by the server', async () => {
    const shop = await groceryShop('Shift Checks');
    const cashier = await staffOf(shop, 'cashier');
    const api = await apiAs(cashier.email, cashier.password);
    await expectRefused(await api.post('/api/retail/shifts/open', { data: {} }), 400, 'Type the cash in the drawer at the start (0 if none).');
    await expectRefused(await api.post('/api/retail/shifts/open', { data: { openingCash: -1 } }), 400, 'The opening cash must be between ₹0 and ₹1,00,000.');
    await expectRefused(await api.post('/api/retail/shifts/open', { data: { openingCash: 10.555 } }), 400, 'Use at most 2 decimals in the amount.');
    await ok(await api.post('/api/retail/shifts/open', { data: { openingCash: 100 } }));
    await expectRefused(await api.post('/api/retail/shifts/open', { data: { openingCash: 100 } }), 409, 'Your shift is already open.');
    await expectRefused(await api.post('/api/retail/shifts/current/close', { data: { counts: { 2000: 1 } } }), 400, '₹2000 is not a note or coin the drawer takes.');
    await expectRefused(await api.post('/api/retail/shifts/current/close', { data: {} }), 400, 'Count the cash in the drawer, note by note.');
    await expectRefused(await api.post('/api/retail/shifts/current/close', { data: { counts: { 100: 1, 5: 1 } } }), 400,
      'The drawer has ₹5.00 more than expected. Write a note for the manager.');
    const z = await ok(await api.post('/api/retail/shifts/current/close', { data: { counts: { 100: 1 } } }));
    expect(z.kind).toBe('Z');
    expect(z.difference).toBe(0);
  });

  test('GSHF-06 a cash refund and a khata payment in cash count in the drawer', async () => {
    const shop = await groceryShop('Shift Money', { customers: true });
    const manager = await staffOf(shop, 'manager');
    const api = await apiAs(manager.email, manager.password);
    await ok(await api.post('/api/retail/shifts/open', { data: { openingCash: 300 } }));
    const bill = await sell(api, lines(shop, 4), { cash: 100 });
    await ok(await api.post(`/api/retail/returns/bill/${bill.number}`, { data: { lines: [{ position: 1, quantity: 1 }], refund: 'cash', reason: 'Damaged' } }));
    await sell(api, lines(shop, 2), { khata: 50, customerId: shop.c.ramesh.id });
    await ok(await api.post(`/api/retail/khata/customers/${shop.c.ramesh.id}/payments`, { data: { amount: 20, mode: 'cash' } }));
    const x = (await ok(await api.get('/api/retail/shifts/current'))).shift;
    // 300 + 100 (bill) - 25 (refund) + 20 (khata cash) = 395.
    expect(x.cashRefunds).toBe(25);
    expect(x.khataCashIn).toBe(20);
    expect(x.khataSales).toBe(50);
    expect(x.expectedCash).toBe(395);
  });
});
