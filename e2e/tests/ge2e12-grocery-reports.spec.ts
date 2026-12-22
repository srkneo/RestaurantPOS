import { readFileSync } from 'node:fs';
import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused, putSettings } from './support/biz';
import { groceryShop, staffOf, openCounter, scan, payOnScreen, sell, hold, rs, type Bill, type Product, type Shop } from './support/grocery';

// GE2E12 (Mahesh, 15 Dec 2026): grocery test plan section 12 (GRPT-01 to GRPT-18).
// Reports screen /retail/reports (RTL09b) and /api/retail/reports/sales, /gst.csv, /stock-value (RTL09a).

const SMOKE = { tag: '@grocery-smoke' };
type Api = APIRequestContext;

// India time: the business day that starts at the given hour, as yyyy-mm-dd.
const istDay = (startHour: number) => new Date(Date.now() + 5.5 * 3600e3 - startHour * 3600e3).toISOString().slice(0, 10);
const istHour = () => new Date(Date.now() + 5.5 * 3600e3).getUTCHours();
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const m2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T>(rows: T[], f: (r: T) => number) => m2(rows.reduce((a, r) => a + Number(f(r) ?? 0), 0));

const report = async (api: Api, query = '') => ok(await api.get(`/api/retail/reports/sales${query}`));
const khataPay = async (api: Api, customerId: number, amount: number, mode: string) =>
  ok(await api.post(`/api/retail/khata/customers/${customerId}/payments`, { data: { amount, mode } }));
// A return through the API: finds the bill line of the product, then takes the quantity back.
async function giveBack(api: Api, number: number, product: Product, quantity: number, refund: string, reason = 'Torn pack') {
  const bill = await ok(await api.get(`/api/retail/returns/bill/${number}`));
  const line = bill.lines.find((l: { productId: number }) => l.productId === product.id);
  return ok(await api.post(`/api/retail/returns/bill/${number}`, { data: { lines: [{ position: line.position, quantity }], refund, reason } }));
}

// The plan's worked day: bills A (cash 500), B (UPI), C (on Ramesh's khata), a held bill, Ramesh pays ₹50 in cash,
// 1 Detergent back from bill A in cash (₹130). aNumber: bill A was already made on the counter screen.
async function workedDay(shop: Shop, aNumber?: number) {
  const { api, p, c } = shop;
  const a = aNumber ?? (await sell(api, [[p.detergent, 2], [p.butter, 1]], { cash: 500 })).number!;
  const b = await sell(api, [[p.rice, 1], [p.sugar, 1.5]], { upi: 486 });
  const cBill = await sell(api, [[p.butter, 2]], { khata: 112, customerId: c.ramesh.id });
  await hold(api, [[p.butter, 1]]);
  await khataPay(api, c.ramesh.id, 50, 'cash');
  const back = await giveBack(api, a, p.detergent, 1, 'cash');
  expect(back.amount).toBe(130);
  return { a, b: b.number!, c: cBill.number! };
}
const workedShop = () => groceryShop('GE2E Rpt', { customers: true });

// Screen helpers.
async function openReports(page: Page) {
  await page.goto('/retail/reports');
  await expect(page.getByRole('heading', { name: 'Grocery reports' })).toBeVisible({ timeout: 10_000 });
  await expect(region(page, 'Sales')).toBeVisible({ timeout: 10_000 });
}
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
// The amount cell of a labelled row (th scope=row) inside a section.
const cell = (scope: Locator, label: string) =>
  scope.getByRole('row').filter({ has: scope.page().getByRole('rowheader', { name: label, exact: true }) }).getByRole('cell');
const bodyRows = (scope: Locator, table = 0) => scope.locator('table').nth(table).locator('tbody tr');
async function showRange(page: Page, from: string, to: string) {
  await page.getByLabel('From', { exact: true }).fill(from);
  await page.getByLabel('To', { exact: true }).fill(to);
  await page.getByRole('button', { name: 'Show', exact: true }).click();
}
async function ownerReports(page: Page, shop: Shop) {
  await signIn(page, shop.email, OWNER_PASSWORD);
  await openReports(page);
}

test.describe('read-only checks on an empty grocery shop', () => {
  let shop: Shop;
  let today: string;
  test.beforeAll(async () => {
    shop = await groceryShop('GE2E Rpt');
    today = (await report(shop.api)).from;
  });

  test('GRPT-01 open the reports screen', async ({ page }) => {
    await ownerReports(page, shop);
    await expect(page.getByLabel('From', { exact: true })).toHaveValue(today);
    await expect(page.getByLabel('To', { exact: true })).toHaveValue(today);
    expect(today).toBe(istDay((await ok(await shop.api.get('/api/admin/settings'))).businessDayStartHour));
    for (const name of ['Show', 'Today', 'Last 7 days', 'This month']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    for (const name of ['Sales', 'Money in', 'GST', 'Stock value now']) await expect(region(page, name)).toBeVisible();
    await expect(region(page, 'GST').getByRole('link', { name: 'Download GST (CSV)' })).toBeVisible();
    await expect(region(page, 'Best sellers')).toHaveCount(0); // nothing sold
    await expect(region(page, 'Day by day')).toHaveCount(0); // one day picked
  });

  test('GRPT-02 days with nothing sold', async ({ page }) => {
    await ownerReports(page, shop);
    await showRange(page, '2026-11-01', '2026-11-02');
    await expect(region(page, 'Sales')).toContainText('No bills or returns on these days.');
    const money = region(page, 'Money in');
    await expect(money.getByRole('rowheader')).toHaveText(['Cash in hand', 'UPI in']);
    await expect(money.getByRole('cell')).toHaveText(['₹0.00', '₹0.00']);
    await expect(region(page, 'GST')).toContainText('No GST on these days.');
    await expect(region(page, 'Best sellers')).toHaveCount(0);
    const days = bodyRows(region(page, 'Day by day'));
    await expect(days).toHaveCount(2);
    await expect(days.nth(0).getByRole('cell')).toHaveText(['2026-11-01', '0', '₹0.00', '₹0.00']);
    await expect(days.nth(1).getByRole('cell')).toHaveText(['2026-11-02', '0', '₹0.00', '₹0.00']);
    await expect(page.getByRole('link', { name: 'Download GST (CSV)' })).toHaveAttribute('href', '/api/retail/reports/gst.csv?from=2026-11-01&to=2026-11-02');
  });

  test('GRPT-10 date checks on the screen (neg)', async ({ page }) => {
    await ownerReports(page, shop);
    let asked = 0;
    page.on('request', (r) => { if (r.url().includes('/api/retail/reports/sales')) asked++; });
    const cases: Array<[string, string, string]> = [['2026-12-20', '2026-12-15', 'The end date is before the start date.'],
      ['', '2026-12-15', 'Pick both dates.'], ['2026-01-01', '2026-04-30', 'Pick at most 92 days.']];
    for (const [from, to, message] of cases) {
      await showRange(page, from, to);
      await expect(page.getByRole('alert')).toContainText(message);
      await expect(page.getByRole('alert').getByRole('button', { name: 'Try again' })).toBeVisible();
    }
    expect(asked).toBe(0); // nothing went to the server
    await showRange(page, '2026-01-01', '2026-04-02'); // 92 days is allowed
    await expect(region(page, 'Sales')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(asked).toBe(1);
  });

  test('GRPT-11 date checks by the server (neg)', async () => {
    const api = shop.api;
    await expectRefused(await api.get('/api/retail/reports/sales?from=15-12-2026'), 400, 'Use dates like 2026-12-15.');
    await expectRefused(await api.get('/api/retail/reports/sales?from=2026-11-02&to=2026-11-01'), 400, 'The end date is before the start date.');
    await expectRefused(await api.get('/api/retail/reports/sales?from=2026-01-01&to=2026-04-30'), 400, 'Pick at most 92 days.');
    await expectRefused(await api.get('/api/retail/reports/gst.csv?to=yesterday'), 400, 'Use dates like 2026-12-15.');
    const one = await report(api, '?from=2026-11-01');
    expect([one.from, one.to, one.days.length]).toEqual(['2026-11-01', '2026-11-01', 1]);
    const now = await report(api);
    expect([now.from, now.to]).toEqual([today, today]);
  });
});

test('GRPT-03 sales of the day add up', SMOKE, async ({ page, browser }) => {
  const shop = await workedShop();
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  for (const code of ['8901000000057', '8901000000057', '8901000000026']) await scan(page, code); // Detergent x2, Butter
  const receipt = await payOnScreen(page, { cash: 500 }, 'Give back ₹184.00');
  const a = Number(/Bill no\. INV\/\d{2}-\d{2}\/(\d+)/.exec((await receipt.textContent()) ?? '')?.[1]);
  await workedDay(shop, a);
  const owner = await (await browser.newContext()).newPage();
  await ownerReports(owner, shop);
  const sales = region(owner, 'Sales');
  await expect(cell(sales, 'Bills')).toHaveText('3'); // the held bill is not a sale
  await expect(cell(sales, 'Billed')).toHaveText('₹914.00');
  await expect(sales.getByRole('rowheader', { name: 'Discount given' })).toHaveCount(0);
  await expect(cell(sales, 'Customers saved on MRP')).toHaveText('₹56.00');
  await expect(cell(sales, 'Returns (1)')).toHaveText('₹130.00');
  await expect(cell(sales, 'Net sales')).toHaveText('₹784.00');
});

test('GRPT-04 money in: cash and UPI', SMOKE, async ({ page }) => {
  const shop = await workedShop();
  await workedDay(shop);
  await ownerReports(page, shop);
  const money = region(page, 'Money in');
  await expect(money.getByRole('rowheader')).toHaveText(['Cash in hand', 'UPI in', 'Put on khata', 'Khata paid back in cash', 'Returns paid in cash']);
  await expect(money.getByRole('cell')).toHaveText(['₹236.00', '₹486.00', '₹112.00', '₹50.00', '₹130.00']);
  await expect(money).toContainText('Cash in hand is cash kept on bills, less cash given back, plus khata paid in cash.');
  await expect(money).not.toContainText(/card/i);
});

test('GRPT-05 GST by rate and by HSN, return taken off', SMOKE, async ({ page }) => {
  const shop = await workedShop();
  await workedDay(shop);
  await ownerReports(page, shop);
  const gst = region(page, 'GST');
  await expect(gst.locator('table').nth(0).locator('thead th')).toHaveText(['Rate', 'Taxable', 'CGST', 'SGST', 'Total']);
  const byRate = [['5%', '₹462.86', '₹11.57', '₹11.57', '₹486.00'], ['12%', '₹150.00', '₹9.00', '₹9.00', '₹168.00'], ['18%', '₹110.17', '₹9.92', '₹9.91', '₹130.00']];
  const byHsn = [['0405', '12%', '₹150.00', '₹9.00', '₹9.00', '₹168.00'], ['1006', '5%', '₹400.00', '₹10.00', '₹10.00', '₹420.00'],
    ['1701', '5%', '₹62.86', '₹1.57', '₹1.57', '₹66.00'], ['3402', '18%', '₹110.17', '₹9.92', '₹9.91', '₹130.00']];
  await expect(bodyRows(gst, 0)).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect(bodyRows(gst, 0).nth(i).getByRole('cell')).toHaveText(byRate[i]);
  await expect(gst.getByRole('heading', { name: 'By HSN' })).toBeVisible();
  await expect(bodyRows(gst, 1)).toHaveCount(4);
  for (let i = 0; i < 4; i++) await expect(bodyRows(gst, 1).nth(i).getByRole('cell')).toHaveText(byHsn[i]);
  await expect(gst).toContainText('Returns are taken off on the day they were made.');
});

test('GRPT-06 download GST (CSV)', SMOKE, async ({ page }) => {
  const shop = await workedShop();
  await workedDay(shop);
  const day = (await report(shop.api)).from;
  await ownerReports(page, shop);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download GST (CSV)' }).click()]);
  expect(download.suggestedFilename()).toBe(`grocery-gst-${day}-to-${day}.csv`);
  expect(readFileSync(await download.path(), 'utf8').trim().split(/\r?\n/)).toEqual([
    'HSN,GST rate,Taxable value,CGST,SGST,Total tax,Total',
    '0405,12.00,150.00,9.00,9.00,18.00,168.00',
    '1006,5.00,400.00,10.00,10.00,20.00,420.00',
    '1701,5.00,62.86,1.57,1.57,3.14,66.00',
    '3402,18.00,110.17,9.92,9.91,19.83,130.00',
    'Total,,723.03,30.49,30.48,60.97,784.00',
  ]);
  // A product with no HSN shows "No HSN" in the first column (Papad local, in a shop of its own).
  const papadShop = await groceryShop('GE2E Rpt', { products: ['papad'], store: false });
  await sell(papadShop.api, [[papadShop.p.papad, 1]]);
  const csv = await (await papadShop.api.get(`/api/retail/reports/gst.csv?from=${day}&to=${day}`)).text();
  expect(csv.split('\n')[1]).toMatch(/^No HSN,5\.00,/);
});

test('GRPT-07 best sellers', async ({ page }) => {
  const shop = await workedShop();
  const { a } = await workedDay(shop);
  await ownerReports(page, shop);
  const top = region(page, 'Best sellers');
  await expect(top.locator('thead th')).toHaveText(['Product', 'Quantity', 'Amount']);
  const rows = [['Rice 5 kg', '1', '₹420.00'], ['Butter 100 g', '3', '₹168.00'], ['Detergent 1 kg', '1', '₹130.00'], ['Sugar loose', '1.500', '₹66.00']];
  await expect(bodyRows(top)).toHaveCount(4);
  for (let i = 0; i < 4; i++) await expect(bodyRows(top).nth(i).getByRole('cell')).toHaveText(rows[i]);
  // A product whose amount is 0 after returns is left out.
  await giveBack(shop.api, a, shop.p.detergent, 1, 'cash');
  await openReports(page);
  await expect(bodyRows(top)).toHaveCount(3);
  await expect(top).not.toContainText('Detergent 1 kg');
});

test('GRPT-08 returns by UPI and khata, khata paid by UPI', async ({ page }) => {
  const shop = await workedShop();
  const { b, c } = await workedDay(shop);
  expect((await giveBack(shop.api, b, shop.p.sugar, 0.5, 'upi')).amount).toBe(22);
  expect((await giveBack(shop.api, c, shop.p.butter, 1, 'khata')).amount).toBe(56);
  await khataPay(shop.api, shop.c.ramesh.id, 6, 'upi'); // 112 - 50 cash - 56 returned = 6 still owed
  await ownerReports(page, shop);
  await expect(cell(region(page, 'Sales'), 'Returns (3)')).toHaveText('₹208.00');
  await expect(cell(region(page, 'Sales'), 'Net sales')).toHaveText('₹706.00');
  const money = region(page, 'Money in');
  for (const [label, amount] of [['Cash in hand', '₹236.00'], ['UPI in', '₹470.00'], ['Khata paid back by UPI', '₹6.00'], ['Returns paid by UPI', '₹22.00'], ['Returns taken off khata', '₹56.00']]) {
    await expect(cell(money, label)).toHaveText(amount);
  }
  const hsn = bodyRows(region(page, 'GST'), 1);
  await expect(hsn.filter({ hasText: '0405' }).getByRole('cell')).toHaveText(['0405', '12%', '₹100.00', '₹6.00', '₹6.00', '₹112.00']);
  await expect(hsn.filter({ hasText: '1701' }).getByRole('cell')).toHaveText(['1701', '5%', '₹41.91', '₹1.05', '₹1.04', '₹44.00']);
  const top = bodyRows(region(page, 'Best sellers'));
  const rows = [['Rice 5 kg', '1', '₹420.00'], ['Detergent 1 kg', '1', '₹130.00'], ['Butter 100 g', '2', '₹112.00'], ['Sugar loose', '1.000', '₹44.00']];
  for (let i = 0; i < 4; i++) await expect(top.nth(i).getByRole('cell')).toHaveText(rows[i]);
});

test('GRPT-09 quick ranges and day by day', async ({ page }) => {
  const shop = await workedShop();
  await workedDay(shop);
  const today = (await report(shop.api)).from;
  await signIn(page, shop.email, OWNER_PASSWORD);
  // Quick ranges count from the shop's business day, not the PC's date: the browser clock is 20 days behind.
  await page.clock.setFixedTime(new Date(Date.parse(`${addDays(today, -20)}T12:00:00Z`)));
  await openReports(page);
  const [from, to] = [page.getByLabel('From', { exact: true }), page.getByLabel('To', { exact: true })];
  const days = bodyRows(region(page, 'Day by day'));
  await page.getByRole('button', { name: 'Last 7 days' }).click();
  await expect(from).toHaveValue(addDays(today, -6));
  await expect(to).toHaveValue(today);
  await expect(region(page, 'Day by day').locator('thead th')).toHaveText(['Day', 'Bills', 'Billed', 'Returned']);
  await expect(days).toHaveCount(7);
  await expect(days.nth(6).getByRole('cell')).toHaveText([today, '3', '₹914.00', '₹130.00']);
  await expect(days.nth(0).getByRole('cell')).toHaveText([addDays(today, -6), '0', '₹0.00', '₹0.00']);
  await page.getByRole('button', { name: 'This month' }).click();
  const dayOfMonth = Number(today.slice(8, 10));
  await expect(from).toHaveValue(`${today.slice(0, 8)}01`);
  await expect(to).toHaveValue(today);
  if (dayOfMonth > 1) await expect(days).toHaveCount(dayOfMonth);
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(from).toHaveValue(today);
  await expect(to).toHaveValue(today);
  await expect(region(page, 'Day by day')).toHaveCount(0);
});

test('GRPT-12 business day follows the outlet clock', async ({ page }) => {
  const hour = istHour();
  test.skip(hour === 23, 'no later day start hour exists after 23:00 India time');
  const shop = await groceryShop('GE2E Rpt');
  const staff = await staffOf(shop, 'cashier');
  const cashier = await apiAs(staff.email, staff.password);
  const original = (await ok(await shop.api.get('/api/admin/settings'))).businessDayStartHour;
  await ok(await putSettings(shop.api, { timeZone: 'Asia/Kolkata', businessDayStartHour: hour + 1 }));
  const calendarToday = istDay(0);
  const yesterday = addDays(calendarToday, -1);
  await sell(cashier, [[shop.p.butter, 1]]); // ₹56, before the business day has started
  await ownerReports(page, shop);
  await expect(page.getByLabel('From', { exact: true })).toHaveValue(yesterday);
  await expect(page.getByLabel('To', { exact: true })).toHaveValue(yesterday);
  await expect(cell(region(page, 'Sales'), 'Bills')).toHaveText('1');
  await expect(cell(region(page, 'Sales'), 'Billed')).toHaveText('₹56.00');
  expect((await report(shop.api, `?from=${calendarToday}&to=${calendarToday}`)).bills).toBe(0);
  // Put the day start hour back: a new bill counts on the business day of that hour.
  await ok(await putSettings(shop.api, { businessDayStartHour: original }));
  await sell(cashier, [[shop.p.butter, 1]]);
  const now = await report(shop.api);
  expect(now.from).toBe(istDay(original));
  expect(now.bills).toBeGreaterThanOrEqual(1);
});

test('GRPT-13 stock value now', async ({ page, browser }) => {
  const shop = await groceryShop('GE2E Rpt', { stock: true }); // salt, butter, detergent, rice with cost prices
  await ok(await shop.api.post(`/api/retail/stock/${shop.p.sugar.id}/count`, { data: { counted: 10 } })); // stock, no cost price
  await sell(shop.api, [[shop.p.biscuits, 1]]); // biscuits go below 0 and add nothing
  const manager = await staffOf(shop, 'manager');
  const stock = region(page, 'Stock value now');
  const expectValues = async (on: Page, cost: number, selling: number, mrp: number) => {
    await expect(on.getByTestId('retail-report-stock-cost')).toHaveText(rs(cost));
    await expect(on.getByTestId('retail-report-stock-selling')).toHaveText(rs(selling));
    await expect(on.getByTestId('retail-report-stock-mrp')).toHaveText(rs(mrp));
    await expect(region(on, 'Stock value now')).toContainText('Products with stock: 5');
    await expect(on.getByTestId('retail-report-no-cost')).toHaveText('Products with stock but no cost price: 1. The cost value leaves them out.');
  };
  await ownerReports(page, shop);
  await expect(stock.getByRole('rowheader')).toHaveText(['At cost price', 'At selling price', 'At MRP']);
  await expectValues(page, 5152, 6434, 6882);
  await ok(await shop.api.post(`/api/retail/stock/${shop.p.butter.id}/count`, { data: { counted: 29 } })); // Butter 24 + 5
  await openReports(page);
  await expectValues(page, 5152 + 240, 6434 + 280, 6882 + 290);
  const other = await (await browser.newContext()).newPage();
  await signIn(other, manager.email, manager.password);
  await openReports(other);
  await expectValues(other, 5392, 6714, 7172);
});

test('GRPT-14 discount given shows only when there was one', async ({ page }) => {
  const shop = await groceryShop('GE2E Rpt', { discounts: true, offers: true });
  const { p } = shop;
  await sell(shop.api, [[p.butter, 1]]);
  await ownerReports(page, shop);
  await expect(region(page, 'Sales').getByRole('rowheader', { name: 'Discount given' })).toHaveCount(0);
  // GOFR-14's bill: offers first, then Senior citizen 5% = ₹9.30.
  const bill = await sell(shop.api, [[p.biscuits, 3], [p.salt, 3], [p.butter, 1]], { discountId: shop.d.senior.id });
  expect([bill.discount, bill.total]).toEqual([9.3, 177]);
  await openReports(page);
  await expect(cell(region(page, 'Sales'), 'Discount given')).toHaveText('₹9.30');
});

test('GRPT-15 role access (neg)', async ({ browser }) => {
  const shop = await groceryShop('GE2E Rpt');
  const [manager, cashier] = [await staffOf(shop, 'manager'), await staffOf(shop, 'cashier')];
  const mgr = await (await browser.newContext()).newPage();
  await signIn(mgr, manager.email, manager.password);
  // The menu shows once the features are loaded, so wait for it.
  // With one report page the menu shows it as a plain link.
  const reports = mgr.getByRole('button', { name: 'Reports', exact: true });
  await expect(reports.or(mgr.getByRole('link', { name: 'Grocery reports' })).first()).toBeVisible();
  if (await reports.count()) await reports.click();
  await mgr.getByRole('link', { name: 'Grocery reports' }).click();
  await expect(mgr.getByRole('heading', { name: 'Grocery reports' })).toBeVisible();
  for (const name of ['Sales', 'Money in', 'GST', 'Stock value now']) await expect(region(mgr, name)).toBeVisible();

  const page = await (await browser.newContext()).newPage();
  await openCounter(page, cashier.email, cashier.password);
  const cashierMenu = page.getByRole('button', { name: 'Reports' });
  if (await cashierMenu.count()) await cashierMenu.click();
  await expect(page.getByRole('link', { name: 'Grocery reports' })).toHaveCount(0);
  await page.goto('/retail/reports');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: 'Grocery reports' })).toHaveCount(0);
  const api = await apiAs(cashier.email, cashier.password);
  for (const url of ['/api/retail/reports/sales', '/api/retail/reports/gst.csv', '/api/retail/reports/stock-value']) {
    const res = await api.get(url);
    expect(res.status(), url).toBe(403);
    expect(await res.text()).not.toContain('netSales');
  }
});

// Per outlet: a second outlet can't be added in the app, so only the business split is checked here.
test('GRPT-16 each business and outlet sees only its own (neg)', async ({ page }) => {
  const kirana = await groceryShop('GE2E Rpt', { customers: true, stock: true });
  const other = await groceryShop('GE2E Rpt Other', { customers: true });
  const butter = await sell(kirana.api, [[kirana.p.butter, 2]]);
  await giveBack(kirana.api, butter.number!, kirana.p.butter, 1, 'cash');
  await sell(other.api, [[other.p.rice, 1]], { khata: 420, customerId: other.c.ramesh.id });
  await khataPay(other.api, other.c.ramesh.id, 100, 'cash');
  const [k, o] = [await report(kirana.api), await report(other.api)];
  expect([k.bills, k.sales, k.returnCount, k.khata, k.khataPaidCash]).toEqual([1, 112, 1, 0, 0]);
  expect([o.bills, o.sales, o.returnCount, o.khata, o.khataPaidCash]).toEqual([1, 420, 0, 420, 100]);
  expect(k.byHsn.map((r: { hsn: string }) => r.hsn)).toEqual(['0405']);
  expect(o.byHsn.map((r: { hsn: string }) => r.hsn)).toEqual(['1006']);
  expect(o.topProducts.map((r: { name: string }) => r.name)).toEqual(['Rice 5 kg']);
  expect((await ok(await kirana.api.get('/api/retail/reports/stock-value'))).products).toBeGreaterThan(0);
  expect(await ok(await other.api.get('/api/retail/reports/stock-value'))).toMatchObject({ products: 0, costValue: 0, sellingValue: 0 });
  await ownerReports(page, other);
  await expect(cell(region(page, 'Sales'), 'Bills')).toHaveText('1');
  await expect(region(page, 'GST')).toContainText('1006');
  await expect(region(page, 'GST')).not.toContainText('0405');
});

// Needs a bill from an earlier business day. Bills can't be back-dated through the API, and the report puts a bill on a day
// by its paid time and the current day start hour, so CI would have to wait for an hour to pass between the bill and the return.
test.skip('GRPT-17 return of an older bill counts on the return day', async () => {});

test('GRPT-18 reports match the day\'s bills from all tests', async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await groceryShop('GE2E Rpt', { customers: true, discounts: true, offers: true });
  const { api, p, c } = shop;
  const bills: Bill[] = [
    await sell(api, [[p.biscuits, 3], [p.salt, 3], [p.butter, 1]], { discountId: shop.d.senior.id, cash: 200 }), // ₹177, round off
    await sell(api, [[p.detergent, 1], [p.rice, 1]], { cash: 600 }),
    await sell(api, [[p.sugar, 0.75], [p.butter, 2]], { cash: 50, upi: 95 }),
    await sell(api, [[p.rice, 1], [p.butter, 1]], { cash: 176, khata: 300, customerId: c.ramesh.id }),
  ];
  expect(bills[0].total).toBe(177); // offer bills count at the offer price
  await hold(api, [[p.butter, 1]]);
  await ok(await api.delete(`/api/retail/sales/${(await hold(api, [[p.salt, 1]])).id}`)); // a deleted held bill
  const backs = [await giveBack(api, bills[1].number!, p.rice, 1, 'cash'), await giveBack(api, bills[2].number!, p.butter, 1, 'upi')];
  await khataPay(api, c.ramesh.id, 100, 'cash');
  await khataPay(api, c.ramesh.id, 50, 'upi');

  const billed = sum(bills, (b) => b.total);
  const returned = sum(backs, (r) => r.amount);
  const net = m2(billed - returned);
  const cashIn = m2(sum(bills, (b) => b.cash - b.change) - backs[0].amount + 100);
  const upiIn = m2(sum(bills, (b) => b.upi) - backs[1].amount + 50);
  const r = await report(api);
  expect([r.bills, r.sales, r.returnCount, r.returns, r.netSales, r.cashIn, r.upiIn]).toEqual([4, billed, 2, returned, net, cashIn, upiIn]);
  const csv = (await (await api.get(`/api/retail/reports/gst.csv?from=${r.from}&to=${r.to}`)).text()).trim().split('\n');
  expect(Number(csv[csv.length - 1].split(',')[6])).toBe(m2(net - sum(bills, (b) => b.roundOff))); // CSV total leaves out round-offs

  await ownerReports(page, shop);
  const sales = region(page, 'Sales');
  await expect(cell(sales, 'Bills')).toHaveText('4');
  await expect(cell(sales, 'Billed')).toHaveText(rs(billed));
  await expect(cell(sales, 'Returns (2)')).toHaveText(rs(returned));
  await expect(cell(sales, 'Net sales')).toHaveText(rs(net));
  await expect(cell(region(page, 'Money in'), 'Cash in hand')).toHaveText(rs(cashIn));
  await expect(cell(region(page, 'Money in'), 'UPI in')).toHaveText(rs(upiIn));
});
