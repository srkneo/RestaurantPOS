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

test('GKHT-01 khata is off until a customer is added', async ({ page, browser }) => {
  const shop = await groceryShop('GE2E Khata');
  const cashier = await staffPage(browser, await staffOf(shop, 'cashier'));
  await ownerPage(page, shop);
  await openKhata(page);
  await expect(page.getByText('Credit for regular customers. Only customers added here can buy on khata, up to their limit.')).toBeVisible();
  await expect(page.getByText('No khata customers yet. Khata stays off until you add one.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add customer' })).toBeVisible();
  await openKhata(cashier);
  await expect(cashier.getByText('No khata customers yet. Ask the owner to add them.')).toBeVisible();
  await expect(cashier.getByRole('button', { name: 'Add customer' })).toHaveCount(0);
  await cashier.goto('/retail/billing');
  const dialog = await billAndPay(cashier, [RICE, BUTTER], 476);
  await expect(dialog).toContainText('Take ₹476.00');
  await expect(dialog.getByLabel('Cash', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('UPI', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Khata customer')).toHaveCount(0);
});

test('GKHT-02 owner adds a credit customer with a limit', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata');
  await ownerPage(page, shop);
  await openKhata(page);
  await page.getByRole('button', { name: 'Add customer' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Add khata customer');
  await expect(dialog.getByLabel('Can buy on khata')).toHaveCount(0);
  await expect(dialog).toContainText('Most they can owe at one time, up to ₹1,00,000.');
  await saveCustomer(dialog, { name: 'Ramesh Patel', phone: '+91 98765 00001', limit: '2000' });
  await expect(page.getByText('Ramesh Patel added to the khata.')).toBeVisible();
  await expect(row(page, 'Ramesh Patel').locator('td').first()).toContainText('9876500001');
  await expectRow(page, 'Ramesh Patel', 2000, 0, 2000);
  await expect(page.getByRole('button', { name: 'Take payment from Ramesh Patel' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Open the khata of Ramesh Patel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit Ramesh Patel' })).toBeVisible();
  await expect(page.getByTestId('retail-khata-owed')).toHaveText('Customers on this list owe ₹0.00 in all.');
});

test('GKHT-03 add more customers; mobile is optional', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata');
  await ok(await shop.api.post('/api/retail/khata/customers', { data: CUSTOMERS.ramesh })); // GKHT-02's customer
  await ownerPage(page, shop);
  await openKhata(page);
  for (const [name, phone, limit] of [['Sita Shah', '98765-00002', '500'], ['Mohan Lal', '', '100000']]) {
    await page.getByRole('button', { name: 'Add customer' }).click();
    await saveCustomer(page.getByRole('dialog'), { name, phone, limit });
    await expect(page.getByText(`${name} added to the khata.`)).toBeVisible();
  }
  await expect(row(page, 'Sita Shah').locator('td').first()).toContainText('9876500002');
  await expect(row(page, 'Mohan Lal').locator('td').first()).toHaveText('Mohan Lal'); // no mobile line
  await expect(row(page, 'Mohan Lal').locator('td').nth(1)).toHaveText(rs(100000));
  await expect(page.locator('tbody tr td:first-child')).toContainText(['Mohan Lal', 'Ramesh Patel', 'Sita Shah']);
});

test('GKHT-04 customer field checks (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata');
  await ownerPage(page, shop);
  await openKhata(page);
  await page.getByRole('button', { name: 'Add customer' }).click();
  const dialog = page.getByRole('dialog');
  const refused = async (f: { name: string; phone: string; limit: string }, message: string) => {
    await saveCustomer(dialog, f);
    await expect(dialog.getByRole('alert')).toHaveText(message);
  };
  await refused({ name: '', phone: '', limit: '500' }, "Type the customer's name.");
  await refused({ name: 'Test One', phone: '12345', limit: '500' }, 'Type a 10-digit mobile number, or leave it empty.');
  await refused({ name: 'Test One', phone: '', limit: '' }, 'Type the credit limit.');
  for (const limit of ['0', '100001', 'abc', '500.555']) {
    await refused({ name: 'Test One', phone: '', limit }, 'The credit limit must be more than ₹0, up to ₹1,00,000, with at most 2 decimals.');
  }
  const [name, note] = [dialog.getByLabel('Name', { exact: true }), dialog.getByLabel('Note (optional)')];
  await name.fill('');
  await name.pressSequentially('a'.repeat(70));
  await expect(name).toHaveValue('a'.repeat(60));
  await note.pressSequentially('b'.repeat(120));
  await expect(note).toHaveValue('b'.repeat(100));
  await expect(dialog).toBeVisible();
  expect(await ok(await shop.api.get('/api/retail/khata/customers?all=true'))).toEqual([]);
});

test('GKHT-05 same mobile twice (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata');
  await ok(await shop.api.post('/api/retail/khata/customers', { data: CUSTOMERS.ramesh }));
  await ownerPage(page, shop);
  await openKhata(page);
  await page.getByRole('button', { name: 'Add customer' }).click();
  const dialog = page.getByRole('dialog');
  await saveCustomer(dialog, { name: 'Suresh Shah', phone: '9876500001', limit: '500' });
  await expect(dialog.getByRole('alert')).toHaveText('Another customer has this mobile number.');
  await saveCustomer(dialog, { phone: '919876500001' });
  await expect(dialog.getByRole('alert')).toHaveText('Another customer has this mobile number.');
  expect(await ok(await shop.api.get('/api/retail/khata/customers?all=true'))).toHaveLength(1);
});

test('GKHT-06 cashier and manager on the Khata page', async ({ browser }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  const cashierLogin = await staffOf(shop, 'cashier');
  const cashier = await staffPage(browser, cashierLogin);
  await openKhata(cashier);
  await expect(row(cashier, 'Ramesh Patel').getByRole('button')).toHaveCount(1);
  await expect(cashier.getByRole('button', { name: 'Take payment from Ramesh Patel' })).toBeVisible();
  for (const name of ['Add customer', 'Open the khata of Ramesh Patel', 'Edit Ramesh Patel']) await expect(cashier.getByRole('button', { name })).toHaveCount(0);
  await expect(cashier.getByLabel('Show stopped customers')).toHaveCount(0);

  const manager = await staffPage(browser, await staffOf(shop, 'manager'));
  await openKhata(manager);
  await expect(manager.getByRole('button', { name: 'Open the khata of Ramesh Patel' })).toBeVisible();
  await expect(manager.getByRole('button', { name: 'Edit Ramesh Patel' })).toBeVisible();
  await expect(manager.getByLabel('Show stopped customers')).toBeVisible();
  await manager.getByRole('button', { name: 'Add customer' }).click();
  await saveCustomer(manager.getByRole('dialog'), { name: 'Kiran Joshi', limit: '300' });
  await expect(manager.getByText('Kiran Joshi added to the khata.')).toBeVisible();

  const api = await apiAs(cashierLogin.email, cashierLogin.password);
  await expectRefused(await api.post('/api/retail/khata/customers', { data: { name: 'Cashier Add', creditLimit: 100 } }), 403);
  await expectRefused(await api.get(`/api/retail/khata/customers/${shop.c.ramesh.id}`), 403);
});

test('GKHT-07 search by name or mobile', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  await onKhata(shop, shop.c.ramesh, 300);
  await ownerPage(page, shop);
  await openKhata(page);
  const names = page.locator('tbody tr td:first-child');
  const owed = page.getByTestId('retail-khata-owed');
  const search = async (text: string) => {
    await page.getByLabel('Name or mobile').fill(text);
    await page.getByRole('button', { name: 'Search' }).click();
  };
  await search('ramesh');
  await expect(names).toHaveCount(1);
  await expect(names).toContainText(['Ramesh Patel']);
  await expect(owed).toHaveText('Customers on this list owe ₹300.00 in all.');
  await search('00002'); // 4 or more digits match the mobile
  await expect(names).toHaveCount(1);
  await expect(names).toContainText(['Sita Shah']);
  await expect(owed).toHaveText('Customers on this list owe ₹0.00 in all.');
  await search('987');
  await expect(page.getByText('No customer matches this search.')).toBeVisible();
  await search('');
  await expect(names).toHaveCount(3);
  await expect(owed).toHaveText('Customers on this list owe ₹300.00 in all.');
});

test('GKHT-08 put the rest of a bill on khata at the counter', SMOKE, async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  const dialog = await billAndPay(page, [RICE, BUTTER], 476);
  const picker = dialog.getByLabel('Khata customer');
  await expect(picker.locator('option')).toHaveText(['No khata', 'Mohan Lal (can take ₹100000.00)', 'Ramesh Patel (can take ₹2000.00)', 'Sita Shah (can take ₹500.00)']);
  await expect(picker).toHaveValue('');
  await expect(dialog.getByLabel('On khata')).toHaveCount(0);
  await pick(dialog, 'Ramesh Patel (can take ₹2000.00)');
  await expect(dialog.getByRole('button', { name: 'Rest on khata' })).toBeVisible();
  await dialog.getByLabel('Cash', { exact: true }).fill('176');
  await dialog.getByRole('button', { name: 'Rest on khata' }).click();
  await expect(dialog.getByLabel('On khata')).toHaveValue('300');
  await expect(check(page)).toHaveText('Give back ₹0.00');
  await dialog.getByRole('button', { name: 'Save bill' }).click();
  await expect(receiptRow(page, 'Cash')).toContainText('₹176.00');
  await expect(receiptRow(page, 'On khata')).toContainText('₹300.00');
  await openKhata(page);
  await expectRow(page, 'Ramesh Patel', 2000, 300, 1700);
});

test('GKHT-09 GKHT-10 credit limit refusal at the counter; rest on khata never passes the limit', SMOKE, async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true, stock: true });
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  const dialog = await billAndPay(page, [RICE, RICE], 840);
  await pick(dialog, 'Sita Shah (can take ₹500.00)');
  const khata = dialog.getByLabel('On khata');
  await khata.fill('840');
  await expect(check(page)).toHaveText('This customer can take only ₹500.00 more on khata.');
  await dialog.getByRole('button', { name: 'Save bill' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('This customer can take only ₹500.00 more on khata.');
  expect(await stockOf(shop.api, shop.p.rice)).toBe(5);
  expect(await balanceOf(shop.api, shop.c.sita)).toBe(0);
  // GKHT-10: with nothing else typed, Rest on khata fills only what Sita can take.
  await khata.fill('');
  await dialog.getByRole('button', { name: 'Rest on khata' }).click();
  await expect(khata).toHaveValue('500');
  await expect(check(page)).toHaveText('₹340.00 more is needed.');
  await dialog.getByLabel('Cash', { exact: true }).fill('340');
  await expect(check(page)).toHaveText('Give back ₹0.00');
  await dialog.getByRole('button', { name: 'Save bill' }).click();
  await expect(receiptRow(page, 'On khata')).toContainText('₹500.00');
  expect(await balanceOf(shop.api, shop.c.sita)).toBe(500);
  await page.getByRole('button', { name: 'Next customer' }).click();
  const next = await billAndPay(page, [BUTTER], 56);
  await expect(next.getByLabel('Khata customer').locator('option', { hasText: 'Sita Shah' })).toHaveText('Sita Shah (can take ₹0.00)');
});

test('GKHT-11 khata amount checks in the pay dialog (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true });
  await openCounter(page, shop.email, OWNER_PASSWORD);
  const dialog = await billAndPay(page, [RICE, BUTTER], 476);
  await pick(dialog, 'Ramesh Patel (can take ₹2000.00)');
  const [cash, upi, khata] = [dialog.getByLabel('Cash', { exact: true }), dialog.getByLabel('UPI', { exact: true }), dialog.getByLabel('On khata')];
  const refused = async (message: string) => {
    await expect(check(page)).toHaveText(message);
    await dialog.getByRole('button', { name: 'Save bill' }).click();
    await expect(dialog.getByRole('alert')).toHaveText(message);
  };
  await upi.fill('200');
  await khata.fill('300');
  await refused("The khata part can't be more than the bill after UPI.");
  await upi.fill('');
  for (const bad of ['-5', '10.555', 'abc']) {
    await khata.fill(bad);
    await refused('Type amounts in numbers.');
  }
  await cash.fill('100');
  await khata.fill('300');
  await refused('₹76.00 more is needed.');
  expect(await balanceOf(shop.api, shop.c.ramesh)).toBe(0);
  await pick(dialog, 'No khata');
  await expect(khata).toHaveCount(0);
  await pick(dialog, 'Ramesh Patel (can take ₹2000.00)');
  await expect(khata).toHaveValue(''); // the typed khata was dropped
});

test('GKHT-12 server refuses a stale khata bill (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Khata', { customers: true, stock: true });
  const cashier = await staffOf(shop, 'cashier');
  const { ramesh, mohan } = shop.c;
  await onKhata(shop, ramesh, 300);
  const stock = await stockOf(shop.api, shop.p.rice);
  await openCounter(page, cashier.email, cashier.password);
  const dialog = await billAndPay(page, [RICE, BUTTER], 476);
  await pick(dialog, 'Ramesh Patel (can take ₹1700.00)');
  await dialog.getByLabel('On khata').fill('476');
  await ok(await putCustomer(shop.api, ramesh, { creditLimit: 300 })); // the owner lowers the limit meanwhile
  await dialog.getByRole('button', { name: 'Save bill' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Ramesh Patel can take ₹0.00 more on khata. Take the rest in cash or UPI.');
  await ok(await putCustomer(shop.api, ramesh, { creditLimit: 2000 }));
  await pick(dialog, 'Mohan Lal (can take ₹100000.00)');
  await ok(await putCustomer(shop.api, mohan, { isActive: false })); // the owner stops Mohan meanwhile
  await dialog.getByLabel('Cash', { exact: true }).fill('376');
  await dialog.getByLabel('On khata').fill('100');
  await dialog.getByRole('button', { name: 'Save bill' }).click();
  await expect(dialog.getByRole('alert')).toHaveText("This customer can't buy on khata. Ask the owner.");
  expect(await stockOf(shop.api, shop.p.rice)).toBe(stock);
  expect(await balanceOf(shop.api, ramesh)).toBe(300);
  expect(await balanceOf(shop.api, mohan)).toBe(0);
});

async function giveBack(api: APIRequestContext, number: number, product: Product, quantity: number, refund: string, reason: string) {
  const bill = await ok(await api.get(`/api/retail/returns/bill/${number}`));
  const line = bill.lines.find((l: { productId: number }) => l.productId === product.id);
  return ok(await api.post(`/api/retail/returns/bill/${number}`, { data: { lines: [{ position: line.position, quantity }], refund, reason } }));
}
