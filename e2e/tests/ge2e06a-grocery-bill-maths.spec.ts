import { test, expect, type APIRequestContext, type Locator, type Page, type Response } from '@playwright/test';
import { OWNER_PASSWORD, addStaff, ok, pageAs, signIn } from './support/pos';
import { apiAs, expectRefused, newBusiness } from './support/biz';
import {
  DISCOUNTS, addDiscount, changeProduct, groceryShop, hold, openCounter, qtyOf, quote, rs, saleRes, scan, scanBox, sell, staffOf, total,
  type Bill, type Discount, type Lines, type ShopOptions, type Shop,
} from './support/grocery';

// GE2E06 (Mahesh, 15 Dec 2026): grocery test plan section 6 (GBIL-01 to GBIL-25, worked examples E1 to E8).
// Prices include GST; GST per HSN code and rate (CGST and SGST); bill rounded to the rupee; cash and/or UPI only (RTL03, RTL04b).

const B = { salt: '8901000000019', butter: '8901000000026', biscuits: '8901000000033', detergent: '8901000000057', rice: '8901000000064' };
type Hsn = [string, number, number, number, number];
type Example = { total: number; roundOff: number; discount: number; mrpTotal: number; saving: number; hsn: Hsn[] };
// The plan's worked examples (Regular GST, Gujarat): totals and HSN rows (HSN, GST, taxable, CGST, SGST).
const E: Record<string, Example> = {
  E1: { total: 196, roundOff: 0, discount: 0, mrpTotal: 204, saving: 8, hsn: [['2501', 5, 47.62, 1.19, 1.19], ['0405', 12, 50, 3, 3], ['1905', 18, 76.27, 6.87, 6.86]] },
  E2: { total: 554, roundOff: 0.15, discount: 29.15, mrpTotal: 623, saving: 69, hsn: [['1006', 5, 380, 9.5, 9.5], ['1701', 5, 29.86, 0.75, 0.74], ['3402', 18, 104.66, 9.42, 9.42]] },
  E3: { total: 1368, roundOff: 0, discount: 152, mrpTotal: 1630, saving: 262, hsn: [['1006', 5, 1080, 27, 27], ['3402', 18, 198.31, 17.85, 17.84]] },
  E4: { total: 1470, roundOff: 0, discount: 50, mrpTotal: 1630, saving: 160, hsn: [['1006', 5, 1160.52, 29.02, 29.01], ['3402', 18, 213.09, 19.18, 19.18]] },
  // GAP03b (Mahesh, 15 Dec 2026): rounding up never goes above the MRP total, so ₹16.50 at MRP is ₹16.
  E5: { total: 16, roundOff: -0.5, discount: 0, mrpTotal: 16.5, saving: 0.5, hsn: [['1701', 5, 15.71, 0.4, 0.39]] },
  E6: { total: 54, roundOff: -0.3, discount: 0, mrpTotal: 54.3, saving: 0.3, hsn: [['1701', 5, 51.71, 1.3, 1.29]] },
  E7: { total: 445, roundOff: 0, discount: 0, mrpTotal: 478, saving: 33, hsn: [['1006', 5, 400, 10, 10], ['2501', 5, 23.81, 0.6, 0.59]] },
  E8: { total: 194, roundOff: -0.4, discount: 21.6, mrpTotal: 228, saving: 34, hsn: [['0405', 12, 45, 2.7, 2.7], ['1905', 18, 22.88, 2.06, 2.06], ['3402', 18, 99.15, 8.93, 8.92]] },
};
function expectExample(bill: Bill, e: Example) {
  const hsn = bill.hsn.map((h) => [h.hsn, h.gstRate, h.taxable, h.cgst, h.sgst]);
  expect({ total: bill.total, roundOff: bill.roundOff, discount: bill.discount, mrpTotal: bill.mrpTotal, saving: bill.saving, hsn }).toEqual(e);
}
const cart = (s: Shop) => ({
  E1: [[s.p.salt, 2], [s.p.butter, 1], [s.p.biscuits, 3]] as Lines,
  E2: [[s.p.rice, 1], [s.p.detergent, 1], [s.p.sugar, 0.75]] as Lines,
  E3: [[s.p.rice, 3], [s.p.detergent, 2]] as Lines,
});

// A fresh grocery shop (discounts Senior citizen and Staff, as in the plan's section 6 set-up) and its cashier on the counter.
async function counter(page: Page, opts: ShopOptions = {}) {
  const shop = await groceryShop('GE2E Bil', opts);
  shop.d.senior = await addDiscount(shop.api, DISCOUNTS.senior);
  shop.d.staff = await addDiscount(shop.api, DISCOUNTS.staff);
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  return { shop, cashier, api: await apiAs(cashier.email, cashier.password) };
}
// Scan or type, then wait for the line's quantity (scans are not fired faster than the screen takes them).
async function add(page: Page, text: string, name: string, qty: string) {
  await scan(page, text);
  await expect(qtyOf(page, name)).toHaveValue(qty);
}
async function billE1(page: Page) {
  await add(page, B.salt, 'Salt 1 kg', '1');
  await add(page, B.salt, 'Salt 1 kg', '2');
  await add(page, B.butter, 'Butter 100 g', '1');
  await add(page, `3*${B.biscuits}`, 'Biscuits 250 g', '3');
  await expect(total(page)).toHaveText(rs(196));
}
async function billE2(page: Page, senior = true) {
  await add(page, B.rice, 'Rice 5 kg', '1');
  await add(page, B.detergent, 'Detergent 1 kg', '1');
  await add(page, '0.750*Sugar loose', 'Sugar loose', '0.75');
  await expect(total(page)).toHaveText(rs(583));
  if (senior) await pick(page, 'Senior citizen (5% off)');
  if (senior) await expect(total(page)).toHaveText(rs(554));
}
async function billE3(page: Page) {
  await add(page, `3*${B.rice}`, 'Rice 5 kg', '3');
  await add(page, `2*${B.detergent}`, 'Detergent 1 kg', '2');
}
const pick = (page: Page, label: string) => page.getByLabel('Shop discount').selectOption({ label });
const options = (page: Page) => page.getByLabel('Shop discount').locator('option');
const panel = (page: Page, label: string) =>
  page.getByRole('complementary', { name: 'Bill total' }).locator('dl > div', { has: page.getByText(label, { exact: true }) }).locator('dd');
const receipt = (page: Page) => page.getByTestId('retail-receipt');
const receiptRow = (page: Page, label: string) => receipt(page).locator('dl > div', { has: page.getByText(label, { exact: true }) }).locator('dd');
const lastBill = (page: Page) => page.getByRole('region', { name: 'Last bill' });
const alert = (scope: Page | Locator) => scope.getByRole('alert');
const isSave = (r: Response) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/retail/sales';
async function openPay(page: Page, amount: number) {
  await page.getByRole('button', { name: 'Take payment' }).click();
  const dialog = page.getByRole('dialog', { name: `Take ${rs(amount)}` });
  await expect(dialog).toBeVisible();
  return dialog;
}
// Take payment, fill it (All cash by default), check the line, Save bill. Returns the server's answer.
async function pay(page: Page, amount: number, how: { all?: 'All cash' | 'All UPI'; cash?: string; upi?: string } = { all: 'All cash' }, check?: string) {
  const dialog = await openPay(page, amount);
  if (how.all) await dialog.getByRole('button', { name: how.all }).click();
  if (how.cash !== undefined) await dialog.getByLabel('Cash', { exact: true }).fill(how.cash);
  if (how.upi !== undefined) await dialog.getByLabel('UPI', { exact: true }).fill(how.upi);
  if (check) await expect(page.getByTestId('retail-pay-check')).toHaveText(check);
  const [res] = await Promise.all([page.waitForResponse(isSave), dialog.getByRole('button', { name: 'Save bill' }).click()]);
  return { res, dialog };
}
async function expectHsn(page: Page, rows: Hsn[]) {
  const trs = page.getByRole('table', { name: 'GST by HSN code' }).locator('tbody tr');
  await expect(trs).toHaveCount(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const [hsn, rate, taxable, cgst, sgst] = rows[i];
    await expect(trs.nth(i).locator('td')).toHaveText([hsn || '-', `${rate}%`, taxable.toFixed(2), cgst.toFixed(2), sgst.toFixed(2)]);
  }
}
const nextCustomer = (page: Page) => page.getByRole('button', { name: 'Next customer' }).click();
async function setDiscount(api: APIRequestContext, d: Discount, patch: Partial<Discount>) {
  return ok(await api.put(`/api/retail/discounts/${d.id}`, { data: { name: d.name, percent: d.percent, maxAmount: d.maxAmount, isActive: d.isActive, ...patch } }));
}
// The next bill's number proves earlier refused tries saved nothing and used no number.
async function nextNumber(api: APIRequestContext, shop: Shop) {
  return (await sell(api, [[shop.p.salt, 1]])).number;
}

test('GBIL-01 bill E1: three GST rates, no discount', { tag: '@grocery-smoke' }, async ({ page }) => {
  const { shop, api } = await counter(page);
  await expect(scanBox(page)).toBeFocused();
  await billE1(page);
  // Newest on top; Salt scanned twice is one line.
  const rows = page.locator('tr[data-testid^="retail-line-"]');
  // GROCUI2: each row starts with its line number and the item code.
  await expect(rows).toHaveText([/^38901000000033Biscuits 250 g/, /^28901000000026Butter 100 g/, /^18901000000019Salt 1 kg/]);
  await expect(rows.locator('td:nth-of-type(5)')).toHaveText(['₹90.00', '₹56.00', '₹50.00']);
  await expect(rows.nth(2).locator('td').nth(2)).toHaveText('₹28.00');
  await expect(rows.nth(2).locator('td').nth(3)).toHaveText('₹25.00');
  await expect(panel(page, 'Items')).toHaveText('3');
  await expect(panel(page, 'MRP total')).toHaveText('₹204.00');
  await expect(panel(page, 'Discount')).toHaveCount(0);
  await expect(panel(page, 'Round off')).toHaveCount(0);
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹8.00');
  const { res } = await pay(page, 196, { all: 'All cash' }, 'Give back ₹0.00');
  expectExample(await res.json(), E.E1);
  await expect(lastBill(page)).toContainText('Bill 1 paid: ₹196.00');
  await expect(lastBill(page).getByText(/Give back/)).toHaveCount(0);
  await expectHsn(page, E.E1.hsn);
  await expect(page.getByText('Scan the first item to start the bill.')).toBeVisible();
  await expect(scanBox(page)).toHaveValue('');
  expectExample(await quote(api, cart(shop).E1), E.E1);
});

test('GBIL-02 bill E2: loose sugar, Senior citizen discount, round off up, cash and UPI', { tag: '@grocery-smoke' }, async ({ page }) => {
  const { shop, api } = await counter(page);
  await billE2(page, false);
  await expect(page.locator('[data-testid^="retail-line-"]', { hasText: 'Sugar loose' }).locator('td').nth(4)).toHaveText('₹33.00');
  await pick(page, 'Senior citizen (5% off)');
  await expect(panel(page, 'Discount')).toHaveText('-₹29.15');
  await expect(panel(page, 'Round off')).toHaveText('₹0.15');
  await expect(total(page)).toHaveText('₹554.00');
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹69.00');
  const { res } = await pay(page, 554, { cash: '300', upi: '300' }, 'Give back ₹46.00');
  expectExample(await res.json(), E.E2);
  await expect(lastBill(page)).toContainText('Bill 1 paid: ₹554.00');
  await expect(lastBill(page)).toContainText('Give back ₹46.00');
  await expect(receipt(page).locator('dl > div', { hasText: 'Discount Senior citizen' })).toContainText('-₹29.15');
  await expectHsn(page, E.E2.hsn);
  expectExample(await quote(api, cart(shop).E2, { discountId: shop.d.senior.id }), E.E2);
});

test('GBIL-03 discount with no limit (E3) and one stopped at its largest amount (E4)', async ({ page }) => {
  const { shop, api } = await counter(page);
  await billE3(page);
  await pick(page, 'Staff (10% off)');
  await expect(panel(page, 'Discount')).toHaveText('-₹152.00');
  await expect(total(page)).toHaveText('₹1368.00');
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹262.00');
  await pick(page, 'Senior citizen (5% off)');
  await expect(panel(page, 'Discount')).toHaveText('-₹50.00');
  await expect(total(page)).toHaveText('₹1470.00');
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹160.00');
  const { res } = await pay(page, 1470, { all: 'All UPI' });
  expectExample(await res.json(), E.E4);
  await expectHsn(page, E.E4.hsn);
  expectExample(await quote(api, cart(shop).E3, { discountId: shop.d.staff.id }), E.E3);
});

test('GBIL-04 round off: half a rupee down when up would pass the MRP (E5), small amount down (E6, E8)', async ({ page }) => {
  const { shop, api } = await counter(page);
  await add(page, '0.375*Sugar loose', 'Sugar loose', '0.375');
  await expect(panel(page, 'Round off')).toHaveText(/^(-₹0\.50|₹-0\.50)$/);
  await expect(total(page)).toHaveText('₹16.00');
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹0.50');
  await page.getByRole('button', { name: 'Clear bill' }).click();
  await add(page, '1.234*Sugar loose', 'Sugar loose', '1.234');
  await expect(panel(page, 'Round off')).toHaveText(/^(-₹0\.30|₹-0\.30)$/);
  await expect(total(page)).toHaveText('₹54.00');
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹0.30');
  await page.getByRole('button', { name: 'Clear bill' }).click();
  await add(page, B.butter, 'Butter 100 g', '1');
  await add(page, B.biscuits, 'Biscuits 250 g', '1');
  await add(page, B.detergent, 'Detergent 1 kg', '1');
  await pick(page, 'Staff (10% off)');
  await expect(panel(page, 'Discount')).toHaveText('-₹21.60');
  await expect(panel(page, 'Round off')).toHaveText(/^(-₹0\.40|₹-0\.40)$/);
  const { res } = await pay(page, 194);
  expectExample(await res.json(), E.E8);
  await expect(lastBill(page)).toContainText('Bill 1 paid: ₹194.00');
  await expectHsn(page, E.E8.hsn);
  expectExample(await quote(api, [[shop.p.sugar, 0.375]]), E.E5);
  expectExample(await quote(api, [[shop.p.sugar, 1.234]]), E.E6);
});

test('GBIL-05 GST per HSN code: same rate, two codes (E7); a product without HSN', async ({ page }) => {
  await counter(page, { products: ['salt', 'rice', 'papad'] });
  await add(page, B.salt, 'Salt 1 kg', '1');
  await add(page, B.rice, 'Rice 5 kg', '1');
  expectExample(await (await pay(page, 445)).res.json(), E.E7);
  await expectHsn(page, E.E7.hsn);
  await nextCustomer(page);
  await add(page, 'Papad local', 'Papad local', '1');
  await add(page, B.rice, 'Rice 5 kg', '1');
  await pay(page, 440);
  await expect(lastBill(page)).toContainText('Bill 2 paid: ₹440.00');
  await expectHsn(page, [['', 5, 19.05, 0.48, 0.47], ['1006', 5, 400, 10, 10]]);
});

test('GBIL-06 no price above MRP; "Customer saves" only when below MRP (neg)', { tag: '@grocery-smoke' }, async ({ page }) => {
  const { shop } = await counter(page);
  await expectRefused(await changeProduct(shop.api, shop.p.biscuits, { sellingPrice: 32 }), 400, 'The selling price cannot be more than the MRP.');
  expect((await ok(await shop.api.get(`/api/retail/products/${shop.p.biscuits.id}`))).sellingPrice).toBe(30);
  await add(page, B.biscuits, 'Biscuits 250 g', '1');
  await expect(panel(page, 'MRP total')).toHaveText('₹30.00');
  await expect(total(page)).toHaveText('₹30.00');
  await expect(page.getByTestId('retail-saving')).toHaveCount(0);
  await pay(page, 30);
  await expect(receipt(page)).toBeVisible();
  await expect(page.getByTestId('retail-saved')).toHaveCount(0);
  await nextCustomer(page);
  await add(page, B.biscuits, 'Biscuits 250 g', '1');
  await add(page, B.salt, 'Salt 1 kg', '1');
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹3.00');
});

test('GBIL-07 quantity rules on the counter (neg)', async ({ page }) => {
  await counter(page);
  await scan(page, `1.5*${B.salt}`);
  await expect(alert(page)).toHaveText('Salt 1 kg is sold in whole packs.');
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveCount(0);
  await add(page, 'SUG1', 'Sugar loose', '1');
  const sugar = qtyOf(page, 'Sugar loose');
  await sugar.fill('0.1234');
  await expect(alert(page)).toHaveText('Use at most 3 decimals for Sugar loose.');
  for (const bad of ['0', '10000']) {
    await sugar.fill(bad);
    await expect(alert(page)).toHaveText('Check the quantity of Sugar loose.');
  }
  await expect(sugar).toHaveValue('1');
  await add(page, B.salt, 'Salt 1 kg', '1');
  await qtyOf(page, 'Salt 1 kg').fill('2.5');
  await expect(alert(page)).toHaveText('Salt 1 kg is sold in whole packs.');
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('1');
  for (const text of [`0*${B.salt}`, `*${B.salt}`]) {
    await scan(page, text);
    await expect(alert(page)).toHaveText(`Nothing found for ${text}.`);
  }
  await expect(total(page)).toHaveText('₹69.00');
});

test('GBIL-08 a quantity above 9999 is stopped on the screen and by the server (neg)', async ({ page }) => {
  const { shop, api } = await counter(page);
  await add(page, `9999*${B.salt}`, 'Salt 1 kg', '9999');
  // GAP03b (Mahesh, 15 Dec 2026): one more scan is refused on the screen and the line stays at 9999.
  await scan(page, B.salt);
  await expect(alert(page)).toHaveText('Check the quantity of Salt 1 kg.');
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('9999');
  // The server still refuses 10000 when it is sent straight to it, held or paid (API, neg).
  const message = 'Enter a quantity of Salt 1 kg between 0 and 9999.';
  await expectRefused(await saleRes(api, [[shop.p.salt, 10000]], { hold: true }), 400, message);
  await expectRefused(await saleRes(api, [[shop.p.salt, 10000]], { cash: 250000 }), 400, message);
  await page.getByRole('button', { name: 'Clear bill' }).click();
  expect(await ok(await api.get('/api/retail/sales/held'))).toEqual([]);
  expect(await nextNumber(api, shop)).toBe(1);
});

test('GBIL-09 bill numbers: given when paid, never skipped or repeated', { tag: '@grocery-smoke' }, async ({ page }) => {
  test.setTimeout(120_000);
  const { shop, api } = await counter(page);
  await add(page, B.biscuits, 'Biscuits 250 g', '1');
  await pay(page, 30);
  await expect(lastBill(page)).toContainText('Bill 1 paid: ₹30.00');
  await nextCustomer(page);
  await add(page, B.salt, 'Salt 1 kg', '1');
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await expect(page.getByRole('button', { name: 'Held bills (1)' })).toBeVisible();
  await add(page, B.butter, 'Butter 100 g', '1');
  await pay(page, 56);
  await expect(lastBill(page)).toContainText('Bill 2 paid: ₹56.00');
  await nextCustomer(page);
  await page.getByRole('button', { name: 'Held bills (1)' }).click();
  await page.getByRole('dialog', { name: 'Held bills' }).getByRole('button', { name: 'Open' }).click();
  await pay(page, 25);
  await expect(lastBill(page)).toContainText('Bill 3 paid: ₹25.00');
  // The owner of the same business; a refused payment takes no number.
  await expectRefused(await saleRes(shop.api, [[shop.p.biscuits, 1]], { cash: 10 }), 400, '₹20.00 more is needed to pay this bill.');
  expect((await sell(shop.api, [[shop.p.biscuits, 1]])).number).toBe(4);
  // Two counters press Save bill at the same moment: two different numbers in a row.
  const both = await Promise.all([sell(api, [[shop.p.salt, 1]]), sell(shop.api, [[shop.p.butter, 1]])]);
  expect(both.map((b) => b.number).sort()).toEqual([5, 6]);
});

test('GBIL-10 cash and UPI payments and change; no card', async ({ page }) => {
  test.setTimeout(120_000);
  await counter(page);
  const cases: Array<[{ all?: 'All cash' | 'All UPI'; cash?: string; upi?: string }, string, Record<string, string | null>]> = [
    [{ all: 'All cash' }, 'Give back ₹0.00', { Cash: '₹554.00', Change: null }],
    [{ cash: '600' }, 'Give back ₹46.00', { Cash: '₹600.00', Change: '₹46.00' }],
    [{ all: 'All UPI' }, 'Give back ₹0.00', { UPI: '₹554.00', Cash: null, Change: null }],
    [{ cash: '254', upi: '300' }, 'Give back ₹0.00', { Cash: '₹254.00', UPI: '₹300.00', Change: null }],
    [{ cash: '100', upi: '554' }, 'Give back ₹100.00', { Cash: '₹100.00', UPI: '₹554.00', Change: '₹100.00' }],
  ];
  for (const [how, check, rows] of cases) {
    await billE2(page);
    const { res } = await pay(page, 554, how, check);
    expect(res.ok()).toBe(true);
    await expect(lastBill(page)).toContainText(/Bill \d+ paid: ₹554\.00/);
    const change = check === 'Give back ₹0.00' ? 0 : 1;
    await expect(lastBill(page).getByText(check)).toHaveCount(change);
    for (const [label, value] of Object.entries(rows)) {
      if (value === null) await expect(receiptRow(page, label)).toHaveCount(0);
      else await expect(receiptRow(page, label)).toHaveText(value);
    }
    await nextCustomer(page);
  }
  // There is no card choice anywhere in the payment window.
  await billE2(page);
  const dialog = await openPay(page, 554);
  await expect(dialog.getByText(/card/i)).toHaveCount(0);
  await expect(dialog.getByRole('textbox')).toHaveCount(2);
});

test('GBIL-11 payment checks on the screen and the server (neg)', async ({ page }) => {
  const { shop, api } = await counter(page);
  await billE2(page);
  const dialog = await openPay(page, 554);
  const cases: Array<[string, string, string]> = [
    ['', '600', 'UPI cannot be more than the bill.'], ['500', '', '₹54.00 more is needed.'], ['', '', '₹554.00 more is needed.'],
    ['-5', '', 'Type amounts in numbers.'], ['ten', '', 'Type amounts in numbers.'],
  ];
  for (const [cash, upi, message] of cases) {
    await dialog.getByLabel('Cash', { exact: true }).fill(cash);
    await dialog.getByLabel('UPI', { exact: true }).fill(upi);
    await expect(page.getByTestId('retail-pay-check')).toHaveText(message);
    await dialog.getByRole('button', { name: 'Save bill' }).click();
    await expect(alert(dialog)).toHaveText(message);
    await expect(dialog).toBeVisible();
  }
  const e2 = cart(shop).E2;
  const discountId = shop.d.senior.id;
  await expectRefused(await saleRes(api, e2, { discountId, upi: 600 }), 400, 'The UPI amount cannot be more than the bill.');
  await expectRefused(await saleRes(api, e2, { discountId, cash: 500 }), 400, '₹54.00 more is needed to pay this bill.');
  await expectRefused(await saleRes(api, e2, { discountId, cash: -5 }), 400, 'Amounts cannot be below 0.');
  await expectRefused(await saleRes(api, e2, { discountId, card: 554 }), 400, '₹554.00 more is needed to pay this bill.');
  expect(await nextNumber(api, shop)).toBe(1);
});

test('GBIL-12 the cashier can use only the owner\'s discounts', async ({ page }) => {
  const { shop, api } = await counter(page);
  await expect(options(page)).toHaveText(['No discount', 'Senior citizen (5% off)', 'Staff (10% off)']);
  // GAP01b: the counter has two text boxes, the scan box and the held bill's name.
  // GROCUI5: the scan box opens a list of matching products, so for a screen reader it is a combobox.
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('combobox', { name: 'Scan barcode or type code or name' })).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('textbox', { name: 'Name for held bill (optional)' })).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('textbox', { name: /discount|%|amount/i })).toHaveCount(0);
  await expectRefused(await api.post('/api/retail/discounts', { data: { name: 'My own 50%', percent: 50 } }), 403);
  expect((await ok(await shop.api.get('/api/retail/discounts?all=true'))).map((d: Discount) => d.name)).toEqual(['Senior citizen', 'Staff']);
  for (const d of [shop.d.senior, shop.d.staff]) await setDiscount(shop.api, d, { isActive: false });
  await page.reload();
  await expect(options(page)).toHaveText(['No discount']);
  await expect(page.getByLabel('Shop discount')).toBeDisabled();
});

test('GBIL-13 discount set-up checks for the owner and the manager (API, neg)', async () => {
  const shop = await groceryShop('GE2E Bil', { products: [] });
  const manager = await staffOf(shop, 'manager');
  const mgr = await apiAs(manager.email, manager.password);
  const post = (api: APIRequestContext, data: Record<string, unknown>) => api.post('/api/retail/discounts', { data });
  const nameMsg = 'Enter a discount name of at most 60 characters.';
  const pctMsg = 'The discount must be more than 0% and at most 90%.';
  await expectRefused(await post(shop.api, { name: '', percent: 5 }), 400, nameMsg);
  await expectRefused(await post(shop.api, { name: 'N'.repeat(61), percent: 5 }), 400, nameMsg);
  await expectRefused(await post(shop.api, { name: 'Zero', percent: 0 }), 400, pctMsg);
  await expectRefused(await post(shop.api, { name: 'Too much', percent: 95 }), 400, pctMsg);
  await expectRefused(await post(mgr, { name: 'Too much', percent: 95 }), 400, pctMsg);
  await expectRefused(await post(shop.api, { name: 'Odd', percent: 5, maxAmount: 0 }), 400, 'The largest discount must be more than ₹0, or empty for no limit.');
  expect(await ok(await shop.api.get('/api/retail/discounts?all=true'))).toEqual([]);
  const festival = await ok(await post(shop.api, { name: 'Festival', percent: 2.5, maxAmount: null }));
  expect(festival).toMatchObject({ name: 'Festival', percent: 2.5, maxAmount: null, isActive: true });
  expect(await ok(await post(mgr, { name: 'Clearance', percent: 90 }))).toMatchObject({ percent: 90 });
  expect(await setDiscount(mgr, festival, { percent: 3 })).toMatchObject({ percent: 3 });
});
