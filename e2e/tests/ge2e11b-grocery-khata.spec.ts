import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, openCounter, scan, total, sell, saleRes, stockOf, rs, CUSTOMERS, type Customer, type Product, type Shop } from './support/grocery';

// GE2E11 (Mahesh, 15 Dec 2026): grocery test plan section 11 (GKHT-01 to GKHT-23).
// Khata page /retail/khata (RTL08d), khata in the counter pay dialog (RTL08e), server rules (RTL08b).
// Money on these screens is formatMoney ('₹' + toFixed(2)), so the plan's ₹2,000.00 reads ₹2000.00 here.

const RICE = '8901000000064';
const BUTTER = '8901000000026';
const SMOKE = { tag: '@grocery-smoke' };

const ownerPage = (page: Page, shop: Shop) => signIn(page, shop.email, OWNER_PASSWORD);
async function staffPage(browser: import('@playwright/test').Browser, staff: { email: string; password: string }) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, staff.email, staff.password);
  return page;
}
async function openKhata(page: Page) {
  await page.goto('/retail/khata');
  await expect(page.getByRole('heading', { name: 'Khata', exact: true })).toBeVisible({ timeout: 10_000 });
}
const row = (page: Page, name: string) => page.locator('tbody tr', { hasText: name });
// The money cells of a row: Credit limit, Owes, Can still take.
const expectRow = (page: Page, name: string, limit: number, owes: number, canTake: number) =>
  expect(row(page, name).locator('td').filter({ hasText: /^₹/ })).toHaveText([rs(limit), rs(owes), rs(canTake)]);
// The Add customer / Edit dialog: fills the given boxes and presses Save customer.
async function saveCustomer(dialog: Locator, f: { name?: string; phone?: string; limit?: string }) {
  if (f.name !== undefined) await dialog.getByLabel('Name', { exact: true }).fill(f.name);
  if (f.phone !== undefined) await dialog.getByLabel('Mobile (optional)').fill(f.phone);
  if (f.limit !== undefined) await dialog.getByLabel('Credit limit').fill(f.limit);
  await dialog.getByRole('button', { name: 'Save customer' }).click();
}
// Take payment on a khata row: amount, optional UPI, Save payment.
async function takePayment(page: Page, name: string, amount: string, upi = false) {
  await page.getByRole('button', { name: `Take payment from ${name}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Amount paid').fill(amount);
  if (upi) await dialog.getByLabel('UPI').check();
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  return dialog;
}
// Counter: scan the codes, check the total, open the pay dialog once the khata customers have loaded.
async function billAndPay(page: Page, codes: string[], sum: number) {
  for (const code of codes) await scan(page, code);
  await expect(total(page)).toHaveText(rs(sum));
  const loaded = page.waitForResponse((r) => r.url().includes('/api/retail/khata/customers'));
  await page.getByRole('button', { name: 'Take payment' }).click();
  await loaded;
  return page.getByRole('dialog');
}
const pick = (dialog: Locator, label: string) => dialog.getByLabel('Khata customer').selectOption({ label });
const check = (page: Page) => page.getByTestId('retail-pay-check');
// One paid-by line of the receipt (<div><dt>label</dt><dd>amount</dd></div>).
const receiptRow = (page: Page, label: string) => page.getByTestId('retail-receipt').locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=..');
async function balanceOf(api: APIRequestContext, customer: Customer): Promise<number> {
  const rows: Customer[] = await ok(await api.get('/api/retail/khata/customers?all=true'));
  return Number(rows.find((c) => c.id === customer.id)?.balance);
}
const putCustomer = (api: APIRequestContext, c: Customer, patch: Record<string, unknown>) =>
  api.put(`/api/retail/khata/customers/${c.id}`, { data: { name: c.name, phone: c.phone, creditLimit: c.creditLimit, isActive: true, note: null, ...patch } });
const pay = (api: APIRequestContext, c: Customer, amount: number, mode: string, note?: string) =>
  api.post(`/api/retail/khata/customers/${c.id}/payments`, { data: { amount, mode, note } });
// The plan's counter bill, Rice + Butter = ₹476.00, with part on the customer's khata and the rest in cash.
const onKhata = (shop: Shop, c: Customer, khata: number) => sell(shop.api, [[shop.p.rice, 1], [shop.p.butter, 1]], { cash: 476 - khata, khata, customerId: c.id });
const entries = (page: Page) => page.getByRole('dialog').locator('[data-testid^="retail-khata-entry-"]');

test('GKHT-13 GKHT-14 khata payment in cash, then by UPI clears the khata', SMOKE, async ({ browser }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  await onKhata(shop, shop.c.ramesh, 300);
  const page = await staffPage(browser, await staffOf(shop, 'cashier'));
  await openKhata(page);
  await page.getByRole('button', { name: 'Take payment from Ramesh Patel' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Payment from Ramesh Patel (owes ₹300.00)');
  await expect(dialog.getByLabel('Amount paid')).toHaveValue('300');
  await expect(dialog.getByRole('radio')).toHaveCount(2); // only Cash and UPI
  await expect(dialog.getByLabel('Cash')).toBeChecked();
  await expect(dialog.getByLabel('UPI')).not.toBeChecked();
  await dialog.getByLabel('Amount paid').fill('100');
  await dialog.getByLabel('Note (optional)').fill('Part');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByText('Ramesh Patel paid ₹100.00 in cash. Still owes ₹200.00.')).toBeVisible();
  await expectRow(page, 'Ramesh Patel', 2000, 200, 1800);
  // GKHT-14: UPI clears what is owed.
  await takePayment(page, 'Ramesh Patel', '200', true);
  await expect(page.getByText('Ramesh Patel paid ₹200.00 by UPI. Still owes ₹0.00.')).toBeVisible();
  await expectRow(page, 'Ramesh Patel', 2000, 0, 2000);
  await expect(page.getByRole('button', { name: 'Take payment from Ramesh Patel' })).toBeDisabled();
});

test('GKHT-15 payment checks (neg)', async ({ page, context }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  const { sita } = shop.c;
  await sell(shop.api, [[shop.p.rice, 2]], { cash: 340, khata: 500, customerId: sita.id });
  await ownerPage(page, shop);
  const tabB = await context.newPage();
  await openKhata(tabB);
  await openKhata(page);
  await page.getByRole('button', { name: 'Take payment from Sita Shah' }).click();
  const dialog = page.getByRole('dialog');
  const cases: Array<[string, string]> = [['', 'Type the amount.'], ['abc', 'Use numbers only, like 250 or 99.50.'], ['0', 'The amount must be more than ₹0.'],
    ['10.555', 'Use at most 2 decimals.'], ['600', 'Sita Shah owes ₹500.00. Take at most that.']];
  for (const [text, message] of cases) {
    await dialog.getByLabel('Amount paid').fill(text);
    await dialog.getByRole('button', { name: 'Save payment' }).click();
    await expect(dialog.getByRole('alert')).toHaveText(message);
  }
  // Two tabs: B still shows ₹500.00 owed, so only the server can stop its 300.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await takePayment(page, 'Sita Shah', '300');
  await expect(page.getByText('Sita Shah paid ₹300.00 in cash. Still owes ₹200.00.')).toBeVisible();
  const dialogB = await takePayment(tabB, 'Sita Shah', '300');
  await expect(dialogB.getByRole('alert')).toHaveText('Sita Shah owes ₹200.00. Take at most that.');
  await expectRefused(await pay(shop.api, sita, 50, 'card'), 400, 'Choose how the money came: cash or UPI.');
  expect(await balanceOf(shop.api, sita)).toBe(200);
});

test("GKHT-16 open a customer's khata", async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  const { ramesh } = shop.c;
  const bill = await onKhata(shop, ramesh, 300);
  await ok(await pay(shop.api, ramesh, 100, 'cash', 'Part'));
  await ok(await pay(shop.api, ramesh, 200, 'upi'));
  await ownerPage(page, shop);
  await openKhata(page);
  await page.getByRole('button', { name: 'Open the khata of Ramesh Patel' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Khata of Ramesh Patel');
  await expect(dialog).toContainText('Owes ₹0.00. Credit limit ₹2000.00.');
  await expect(entries(page)).toHaveCount(3);
  const expected = [/Paid by UPI.*[-−]₹200\.00/, /Paid in cash.*Part.*[-−]₹100\.00/, new RegExp(`Bill ${bill.number}.*\\+₹300\\.00`)]; // newest first
  for (let i = 0; i < 3; i++) {
    await expect(entries(page).nth(i)).toHaveText(expected[i]);
    await expect(entries(page).nth(i).locator('td').first()).toHaveText(/\d{4}.*\d{1,2}:\d{2}/); // date and time
  }
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Open the khata of Mohan Lal' }).click();
  await expect(page.getByRole('dialog')).toContainText('Nothing on this khata yet.');
});

test('GKHT-17 a return off the khata shows on the khata', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  // GRET-15: bill R6 (Detergent x2 + Biscuits x2 = ₹320, cash 120, ₹200 on khata), then 1 Detergent back off the khata.
  const r6 = await sell(shop.api, [[shop.p.detergent, 2], [shop.p.biscuits, 2]], { cash: 120, khata: 200, customerId: shop.c.ramesh.id });
  await ownerPage(page, shop);
  await openKhata(page);
  await expectRow(page, 'Ramesh Patel', 2000, 200, 1800);
  expect((await giveBack(shop.api, r6.number!, shop.p.detergent, 1, 'khata', 'Leaking')).amount).toBe(130);
  await openKhata(page);
  await expectRow(page, 'Ramesh Patel', 2000, 70, 1930);
  await page.getByRole('button', { name: 'Open the khata of Ramesh Patel' }).click();
  await expect(entries(page).nth(0)).toHaveText(new RegExp(`Return on bill ${r6.number}.*[-−]₹130\\.00`));
  await expect(entries(page).nth(1)).toHaveText(new RegExp(`Bill ${r6.number}.*\\+₹200\\.00`));
});

test('GKHT-18 lower the limit below what is owed', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  await onKhata(shop, shop.c.sita, 200);
  await ownerPage(page, shop);
  await openKhata(page);
  await page.getByRole('button', { name: 'Edit Sita Shah' }).click();
  await expect(page.getByRole('dialog')).toContainText('Edit Sita Shah');
  await saveCustomer(page.getByRole('dialog'), { limit: '100' });
  await expect(page.getByText('Sita Shah saved.')).toBeVisible();
  await expectRow(page, 'Sita Shah', 100, 200, 0); // what is owed is not wiped
  await page.goto('/retail/billing');
  const dialog = await billAndPay(page, [BUTTER], 56);
  await pick(dialog, 'Sita Shah (can take ₹0.00)');
  await dialog.getByLabel('On khata').fill('10');
  await expect(check(page)).toHaveText('This customer can take only ₹0.00 more on khata.');
  await expectRefused(await saleRes(shop.api, [[shop.p.butter, 1]], { cash: 46, khata: 10, customerId: shop.c.sita.id }), 400,
    'Sita Shah can take ₹0.00 more on khata. Take the rest in cash or UPI.');
  expect(await balanceOf(shop.api, shop.c.sita)).toBe(200);
});

test("GKHT-19 stop a customer's khata", async ({ page, browser }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  const cashier = await staffPage(browser, await staffOf(shop, 'cashier'));
  await onKhata(shop, shop.c.sita, 200);
  await ownerPage(page, shop);
  await openKhata(page);
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Edit Sita Shah' }).click();
  await dialog.getByLabel('Can buy on khata').uncheck();
  await saveCustomer(dialog, {});
  await expect(page.getByText('Sita Shah saved.')).toBeVisible();
  await expect(row(page, 'Sita Shah')).toHaveCount(0);
  await page.getByLabel('Show stopped customers').check();
  await expect(row(page, 'Sita Shah')).toContainText('Stopped');
  await expect(row(page, 'Sita Shah').locator('td').nth(2)).toHaveText(rs(200));
  const cashierSees = async (sees: boolean) => {
    await openKhata(cashier);
    await expect(row(cashier, 'Ramesh Patel')).toHaveCount(1);
    await expect(row(cashier, 'Sita Shah')).toHaveCount(sees ? 1 : 0);
    await cashier.goto('/retail/billing');
    const payDialog = await billAndPay(cashier, [BUTTER], 56);
    await expect(payDialog.getByLabel('Khata customer').locator('option', { hasText: 'Sita Shah' })).toHaveCount(sees ? 1 : 0);
  };
  await cashierSees(false);
  await takePayment(page, 'Sita Shah', '100'); // a stopped customer can still pay back
  await expect(page.getByText('Sita Shah paid ₹100.00 in cash. Still owes ₹100.00.')).toBeVisible();
  await page.getByRole('button', { name: 'Edit Sita Shah' }).click();
  await dialog.getByLabel('Can buy on khata').check();
  await saveCustomer(dialog, {});
  await expect(page.getByText('Sita Shah saved.').last()).toBeVisible();
  await cashierSees(true);
});

test('GKHT-20 whole bill on khata; receipt shows On khata', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  await onKhata(shop, shop.c.ramesh, 300);
  await openCounter(page, shop.email, OWNER_PASSWORD);
  const dialog = await billAndPay(page, [RICE, BUTTER], 476);
  await pick(dialog, 'Ramesh Patel (can take ₹1700.00)');
  await dialog.getByRole('button', { name: 'Rest on khata' }).click(); // Cash and UPI empty
  await expect(dialog.getByLabel('On khata')).toHaveValue('476');
  await expect(check(page)).toHaveText('Give back ₹0.00');
  await dialog.getByRole('button', { name: 'Save bill' }).click();
  await expect(receiptRow(page, 'On khata')).toContainText('₹476.00');
  expect(await balanceOf(shop.api, shop.c.ramesh)).toBe(300 + 476);
});

// Mahesh's rule (15 Dec 2026, fix task FIX04): a bill with a khata part gives no change. Cash can't be more than the
// part not on khata; more is refused on the screen and by the server.
test('GKHT-21 extra cash with a khata part gives no change (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  const NO_CHANGE = 'Part of this bill is on khata, so there is no change: take at most ₹276.00 in cash.';
  await openCounter(page, shop.email, OWNER_PASSWORD);
  const dialog = await billAndPay(page, [RICE, BUTTER], 476);
  await pick(dialog, 'Ramesh Patel (can take ₹2000.00)');
  await dialog.getByLabel('Cash', { exact: true }).fill('300');
  await dialog.getByLabel('On khata').fill('200');
  await expect(check(page)).toHaveText(NO_CHANGE);
  await dialog.getByRole('button', { name: 'Save bill' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(NO_CHANGE);
  await expect(page.getByTestId('retail-receipt')).toHaveCount(0);
  expect(await balanceOf(shop.api, shop.c.ramesh)).toBe(0);
  // The server refuses it too.
  const lines: Array<[Product, number]> = [[shop.p.rice, 1], [shop.p.butter, 1]];
  await expectRefused(await saleRes(shop.api, lines, { cash: 300, khata: 200, customerId: shop.c.ramesh.id }), 400, NO_CHANGE);
  // Cash for exactly the part not on khata is saved with nothing to give back.
  await dialog.getByLabel('Cash', { exact: true }).fill('276');
  await expect(check(page)).toHaveText('Give back ₹0.00');
  await dialog.getByRole('button', { name: 'Save bill' }).click();
  await expect(receiptRow(page, 'On khata')).toContainText('₹200.00');
  expect(await balanceOf(shop.api, shop.c.ramesh)).toBe(200);
});

test('GKHT-22 khata sale sent without a customer (API, neg)', async () => {
  const shop = await groceryShop('GE2E Khata', { customers: true, stock: true });
  const cashier = await staffOf(shop, 'cashier');
  const api = await apiAs(cashier.email, cashier.password);
  const rice: Array<[Product, number]> = [[shop.p.rice, 1]];
  const id = shop.c.ramesh.id;
  await expectRefused(await saleRes(api, rice, { khata: 100, cash: 320 }), 400, 'Pick the customer whose khata this bill goes on.');
  await expectRefused(await saleRes(api, rice, { khata: 100, cash: 320, customerId: 999999 }), 400, "This customer can't buy on khata. Ask the owner.");
  await expectRefused(await saleRes(api, rice, { khata: 99.999, cash: 330, customerId: id }), 400, 'Use at most 2 decimals in the khata amount.');
  await expectRefused(await saleRes(api, rice, { khata: 420, upi: 100, customerId: id }), 400, "The khata amount can't be more than what is left of the bill after UPI.");
  expect(await stockOf(shop.api, shop.p.rice)).toBe(5);
  expect(await balanceOf(shop.api, shop.c.ramesh)).toBe(0);
});

test('GKHT-23 other business sees nothing (neg)', async ({ page }) => {
  const kirana = await groceryShop('GE2E Khata', { customers: true });
  const other = await groceryShop('GE2E Khata Other');
  await ownerPage(page, other);
  await openKhata(page);
  await expect(page.getByText('No khata customers yet. Khata stays off until you add one.')).toBeVisible();
  await expect(page.getByText('Ramesh Patel')).toHaveCount(0);
  await page.goto('/retail/billing');
  const dialog = await billAndPay(page, [BUTTER], 56);
  await expect(dialog.getByLabel('Khata customer')).toHaveCount(0);
  await openKhata(page);
  await page.getByRole('button', { name: 'Add customer' }).click();
  await saveCustomer(page.getByRole('dialog'), { name: 'Ramesh P', phone: '9876500001', limit: '500' }); // same mobile as Test Kirana's Ramesh
  await expect(page.getByText('Ramesh P added to the khata.')).toBeVisible();
  const theirs: Customer[] = await ok(await kirana.api.get('/api/retail/khata/customers?all=true'));
  expect(theirs.map((c) => c.name)).not.toContain('Ramesh P');
});

// A return through the API: finds the bill line of the product, then takes the quantity back.

async function giveBack(api: APIRequestContext, number: number, product: Product, quantity: number, refund: string, reason: string) {
  const bill = await ok(await api.get(`/api/retail/returns/bill/${number}`));
  const line = bill.lines.find((l: { productId: number }) => l.productId === product.id);
  return ok(await api.post(`/api/retail/returns/bill/${number}`, { data: { lines: [{ position: line.position, quantity }], refund, reason } }));
}
