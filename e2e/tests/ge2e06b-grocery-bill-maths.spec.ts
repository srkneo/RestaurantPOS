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

test('GBIL-14 a discount switched off or changed while the counter is open (neg)', async ({ page }) => {
  test.setTimeout(120_000);
  const { shop } = await counter(page);
  await billE3(page);
  await pick(page, 'Staff (10% off)');
  await setDiscount(shop.api, shop.d.staff, { isActive: false });
  // GAP01b: the pay window stays shut with the server's message, and the discount leaves the list.
  await page.getByRole('button', { name: 'Take payment' }).click();
  await expect(alert(page)).toHaveText('This discount is not available. Ask the owner.');
  await expect(page.getByRole('dialog', { name: /^Take ₹/ })).toHaveCount(0);
  await expect(options(page)).toHaveText(['No discount', 'Senior citizen (5% off)']);
  await page.reload();
  await expect(options(page)).toHaveText(['No discount', 'Senior citizen (5% off)']);
  const all = await ok(await shop.api.get('/api/retail/discounts?all=true'));
  expect(all.find((d: Discount) => d.name === 'Staff').isActive).toBe(false);
  await setDiscount(shop.api, shop.d.staff, { isActive: true });
  await page.reload();
  await expect(options(page)).toHaveText(['No discount', 'Senior citizen (5% off)', 'Staff (10% off)']);
  // The owner makes Staff 20% while the counter shows 10%: Take payment asks for the 20% total (GAP01b).
  await setDiscount(shop.api, shop.d.staff, { percent: 20 });
  await billE3(page);
  await pick(page, 'Staff (10% off)');
  await expect(total(page)).toHaveText('₹1368.00');
  const bill: Bill = await (await pay(page, 1216)).res.json();
  expect([bill.number, bill.total, bill.discount]).toEqual([1, 1216, 304]);
  await expect(options(page).filter({ hasText: 'Staff (20% off)' })).toHaveCount(1);
  await expect(lastBill(page)).toContainText('Bill 1 paid: ₹1216.00');
  await expect(lastBill(page).getByText(/Give back/)).toHaveCount(0);
});

test('GBIL-15 hold a bill, serve the next customer, open it again and pay', async ({ page }) => {
  await counter(page);
  await billE1(page);
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await expect(page.getByText('Bill held as Held bill 1.')).toBeVisible();
  await expect(page.getByText('Scan the first item to start the bill.')).toBeVisible();
  await add(page, B.biscuits, 'Biscuits 250 g', '1');
  await page.getByRole('button', { name: 'Held bills (1)' }).click();
  const held = page.getByRole('dialog', { name: 'Held bills' });
  await expect(held.locator('li')).toHaveText([/^Held bill 1: 3 items, ₹196\.00/]);
  await held.getByRole('button', { name: 'Open' }).click();
  await expect(alert(page)).toHaveText('Finish or hold the current bill first.');
  await expect(page.locator('tr[data-testid^="retail-line-"]')).toHaveCount(1);
  await expect(total(page)).toHaveText('₹30.00');
  await page.getByRole('button', { name: 'Clear bill' }).click();
  await page.getByRole('button', { name: 'Held bills (1)' }).click();
  await held.getByRole('button', { name: 'Open' }).click();
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('2');
  await expect(qtyOf(page, 'Biscuits 250 g')).toHaveValue('3');
  await expect(page.getByText('Held bill opened')).toBeVisible();
  await pay(page, 196);
  await expect(lastBill(page)).toContainText('Bill 1 paid: ₹196.00');
  await page.getByRole('button', { name: 'Held bills (0)' }).click();
  await expect(held.getByText('No bills are on hold.')).toBeVisible();
});

test('GBIL-16 a held bill keeps its discount', async ({ page }) => {
  await counter(page);
  await billE2(page);
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await page.getByRole('button', { name: 'Held bills (1)' }).click();
  const held = page.getByRole('dialog', { name: 'Held bills' });
  await expect(held.locator('li')).toHaveText([/^Held bill 1: 3 items, ₹554\.00/]);
  await held.getByRole('button', { name: 'Open' }).click();
  // GAP01a: it opens with Senior citizen picked.
  await expect(page.getByLabel('Shop discount').locator('option:checked')).toHaveText('Senior citizen (5% off)');
  await expect(total(page)).toHaveText('₹554.00');
  await pick(page, 'No discount');
  await expect(total(page)).toHaveText('₹583.00');
});

test('GBIL-17 a held bill opens and is paid at today\'s price', async ({ page }) => {
  test.setTimeout(120_000);
  const { shop } = await counter(page);
  const heldBill = async () => {
    await add(page, `2*${B.detergent}`, 'Detergent 1 kg', '2');
    await page.getByRole('button', { name: 'Hold bill' }).click();
    await expect(page.getByRole('button', { name: 'Held bills (1)' })).toBeVisible();
  };
  // GAP01b: the held bill opens at today's price and says so.
  const reopen = async (amount: number) => {
    await page.getByRole('button', { name: 'Held bills (1)' }).click();
    await page.getByRole('dialog', { name: 'Held bills' }).getByRole('button', { name: 'Open' }).click();
    await expect(total(page)).toHaveText(rs(amount));
    await expect(alert(page)).toHaveText("Prices changed since this bill was held. It now has today's prices.");
  };
  await heldBill();
  await ok(await changeProduct(shop.api, shop.p.detergent, { sellingPrice: 135 }));
  await reopen(270);
  await pay(page, 270, { all: 'All cash' }, 'Give back ₹0.00');
  await expect(lastBill(page)).toContainText('Bill 1 paid: ₹270.00');
  await expect(lastBill(page).getByText(/Give back/)).toHaveCount(0);
  await nextCustomer(page);
  // The price is lowered instead: the bill opens at ₹250.00.
  await ok(await changeProduct(shop.api, shop.p.detergent, { sellingPrice: 130 }));
  await page.reload();
  await heldBill();
  await ok(await changeProduct(shop.api, shop.p.detergent, { sellingPrice: 125 }));
  await reopen(250);
  await pay(page, 250, { cash: '260' }, 'Give back ₹10.00');
  await expect(lastBill(page)).toContainText('Bill 2 paid: ₹250.00');
  await expect(lastBill(page)).toContainText('Give back ₹10.00');
});

test('GBIL-18 delete a held bill; a paid bill cannot be removed (neg)', async ({ page }) => {
  const { shop, api } = await counter(page);
  await add(page, B.salt, 'Salt 1 kg', '1');
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await page.getByRole('button', { name: 'Held bills (1)' }).click();
  const held = page.getByRole('dialog', { name: 'Held bills' });
  await held.getByRole('button', { name: 'Delete' }).click();
  await expect(held.getByText('No bills are on hold.')).toBeVisible();
  await held.getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByRole('button', { name: 'Held bills (0)' })).toBeVisible();
  const paid = await sell(api, [[shop.p.salt, 1]]);
  await expectRefused(await api.delete(`/api/retail/sales/${paid.id}`), 409, 'A paid bill cannot be removed.');
  expect((await ok(await api.get(`/api/retail/sales/${paid.id}`))).status).toBe('paid');
});

test('GBIL-19 at most 20 held bills per business (neg)', async ({ page }) => {
  test.setTimeout(120_000);
  const { shop, api } = await counter(page);
  // Held by the owner and the cashier: the limit counts the business, not the cashier.
  for (let i = 0; i < 20; i++) await hold(i % 2 ? api : shop.api, [[shop.p.biscuits, 1]]);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Held bills (20)' })).toBeVisible();
  await add(page, B.biscuits, 'Biscuits 250 g', '1');
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await expect(alert(page)).toHaveText('At most 20 bills can be held. Pay or remove one first.');
  await expect(qtyOf(page, 'Biscuits 250 g')).toHaveValue('1');
  await page.getByRole('button', { name: 'Clear bill' }).click();
  await page.getByRole('button', { name: 'Held bills (20)' }).click();
  await page.getByRole('dialog', { name: 'Held bills' }).getByRole('button', { name: 'Open' }).first().click();
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await expect(page.getByText(/^Bill held as .+\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Held bills (20)' })).toBeVisible();
});

test('GBIL-20 a held bill paid or deleted on another counter (neg)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { shop, cashier, api } = await counter(page);
  const other = await (await browser.newContext()).newPage();
  const openHeld = async (p: Page) => {
    await p.getByRole('button', { name: /^Held bills \(\d+\)$/ }).click();
    await p.getByRole('dialog', { name: 'Held bills' }).getByRole('button', { name: 'Open' }).click();
    await expect(qtyOf(p, 'Salt 1 kg')).toHaveValue('1');
  };
  const refusedPay = async (message: string) => {
    const dialog = await openPay(page, 25);
    await dialog.getByRole('button', { name: 'All cash' }).click();
    await dialog.getByRole('button', { name: 'Save bill' }).click();
    await expect(alert(dialog)).toHaveText(message);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Clear bill' }).click();
  };
  await add(page, B.salt, 'Salt 1 kg', '1');
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await expect(page.getByRole('button', { name: 'Held bills (1)' })).toBeVisible();
  await openCounter(other, cashier.email, cashier.password);
  await openHeld(page);
  await openHeld(other);
  await pay(other, 25);
  await expect(lastBill(other)).toContainText('Bill 1 paid: ₹25.00');
  await refusedPay('This held bill is already paid.');
  // 3: counter B deletes the held bill instead; A pays.
  await add(page, B.salt, 'Salt 1 kg', '1');
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await openHeld(page);
  await nextCustomer(other);
  await other.getByRole('button', { name: /^Held bills \(\d+\)$/ }).click();
  await other.getByRole('dialog', { name: 'Held bills' }).getByRole('button', { name: 'Delete' }).click();
  await expect(other.getByText('No bills are on hold.')).toBeVisible();
  await refusedPay('This held bill was not found.');
  expect(await nextNumber(api, shop)).toBe(2);
  await other.context().close();
});

test('GBIL-21 a product switched off after it was scanned (neg)', async ({ page }) => {
  const { shop } = await counter(page);
  await billE1(page);
  await ok(await changeProduct(shop.api, shop.p.butter, { isActive: false }));
  const message = 'A product on this bill is no longer on sale. Remove it and scan again.';
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await expect(alert(page)).toHaveText(message);
  // GAP01b: Take payment asks the server first, so the pay window stays shut with the same message.
  await page.getByRole('button', { name: 'Take payment' }).click();
  await expect(alert(page)).toHaveText(message);
  await expect(page.getByRole('dialog', { name: /^Take ₹/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove Butter 100 g' }).click();
  await pay(page, 140);
  await expect(lastBill(page)).toContainText('Bill 1 paid: ₹140.00');
});

test('GBIL-22 a paid bill never changes', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => { (window as unknown as { printed: number }).printed++; };
  });
  const { shop, api } = await counter(page);
  await add(page, B.biscuits, 'Biscuits 250 g', '1');
  const paid: Bill = await (await pay(page, 30)).res.json();
  await ok(await changeProduct(shop.api, shop.p.biscuits, { name: 'Biscuits 250 g new', gstRate: 12 }));
  await page.getByRole('button', { name: 'Print bill' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await expect(receipt(page)).toContainText('Biscuits 250 g');
  await expect(receipt(page)).not.toContainText('Biscuits 250 g new');
  await expectHsn(page, [['1905', 18, 25.42, 2.29, 2.29]]);
  const again: Bill = await ok(await api.get(`/api/retail/sales/${paid.id}`));
  expect([again.lines[0].name, again.lines[0].gstRate, again.total]).toEqual(['Biscuits 250 g', 18, 30]);
  expect(again.hsn.map((h) => [h.hsn, h.gstRate, h.taxable, h.cgst, h.sgst])).toEqual([['1905', 18, 25.42, 2.29, 2.29]]);
});

test('GBIL-23 who can bill: manager and owner yes, waiter no; cashier cannot change discounts (neg)', async ({ browser }) => {
  test.setTimeout(120_000);
  const shop = await groceryShop('GE2E Bil');
  shop.d.staff = await addDiscount(shop.api, DISCOUNTS.staff);
  shop.d.festival = await addDiscount(shop.api, DISCOUNTS.festival);
  const cashier = await staffOf(shop, 'cashier');
  const cashierApi = await apiAs(cashier.email, cashier.password);
  await hold(cashierApi, [[shop.p.salt, 1]]);
  const manager = await staffOf(shop, 'manager');
  let number = 0;
  for (const [email, password] of [[manager.email, manager.password], [shop.email, OWNER_PASSWORD]]) {
    const p = await (await browser.newContext()).newPage();
    await openCounter(p, email, password);
    await expect(p.getByRole('button', { name: 'Held bills (1)' })).toBeVisible();
    await add(p, B.biscuits, 'Biscuits 250 g', '1');
    await pay(p, 30);
    await expect(lastBill(p)).toContainText(`Bill ${++number} paid: ₹30.00`);
    await p.context().close();
  }
  const waiter = await addStaff(shop.api, 'waiter', `${shop.name} waiter`);
  const wp = await pageAs(browser, waiter.email, waiter.password);
  // A waiter has nothing to do in a grocery-only store: no POS link (GROCUI1) and no counter, so the menu is empty.
  const waiterCaps = wp.waitForResponse((r) => r.url().includes('/api/me/capabilities'));
  await wp.goto('/help');
  await waiterCaps;
  await expect(wp.getByRole('heading', { name: 'Help', level: 1 })).toBeVisible();
  await expect(wp.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(0);
  await wp.context().close();
  const waiterApi = await apiAs(waiter.email, waiter.password);
  await expectRefused(await saleRes(waiterApi, [[shop.p.salt, 1]], { cash: 25 }), 403);
  await expectRefused(await cashierApi.put(`/api/retail/discounts/${shop.d.staff.id}`, { data: { name: 'Staff', percent: 50, maxAmount: null, isActive: true } }), 403);
  const seen = await ok(await cashierApi.get('/api/retail/discounts?all=true'));
  expect(seen.map((d: Discount) => d.name)).toEqual(['Staff']);
});

test('GBIL-24 another business cannot see or use this shop\'s bills (neg)', { tag: '@grocery-smoke' }, async ({ page, browser }) => {
  test.setTimeout(120_000);
  const kirana = await groceryShop('GE2E Bil', { products: ['salt'] });
  const held = await hold(kirana.api, [[kirana.p.salt, 1]]);
  await sell(kirana.api, [[kirana.p.salt, 2]]);
  const { shop: other, api } = await counter(page, { products: ['butter'] });
  await page.getByRole('button', { name: 'Held bills (0)' }).click();
  await expect(page.getByRole('dialog', { name: 'Held bills' }).getByText('No bills are on hold.')).toBeVisible();
  await page.getByRole('dialog', { name: 'Held bills' }).getByRole('button', { name: 'Close' }).last().click();
  await scan(page, B.salt);
  await expect(alert(page)).toHaveText(`Nothing found for ${B.salt}.`);
  await add(page, B.butter, 'Butter 100 g', '1');
  await pay(page, 56);
  await expect(lastBill(page)).toContainText('Bill 1 paid: ₹56.00');
  await expectRefused(await api.get(`/api/retail/sales/${held.id}`), 404);
  await expectRefused(await saleRes(api, [[kirana.p.salt, 1]], { cash: 25 }), 400, 'A product on this bill is no longer on sale. Remove it and scan again.');
  expect(other.id).not.toBe(kirana.id);
  // A business without grocery billing.
  const rest = await newBusiness('GE2E Bil Rest', { type: 'restaurant' });
  const rp = await pageAs(browser, rest.email, OWNER_PASSWORD);
  await rp.goto('/retail/billing');
  await expect(rp.getByText('Grocery billing is not switched on for this shop.')).toBeVisible({ timeout: 10_000 });
  await expect(scanBox(rp)).toHaveCount(0);
  await rp.context().close();
});

test('GBIL-25 server checks without the screen; quote saves nothing (API, neg)', async () => {
  const shop = await groceryShop('GE2E Bil', { products: ['salt', 'sugar'] });
  const cashier = await staffOf(shop, 'cashier');
  const api = await apiAs(cashier.email, cashier.password);
  await ok(await changeProduct(shop.api, shop.p.salt, { costPrice: 20 }));
  const many: Lines = Array.from({ length: 301 }, () => [shop.p.salt, 1] as [typeof shop.p.salt, number]);
  await expectRefused(await saleRes(api, [], { cash: 10 }), 400, 'Scan at least one product.');
  await expectRefused(await saleRes(api, many, { cash: 10000 }), 400, 'A bill can have at most 300 lines.');
  await expectRefused(await saleRes(api, [[shop.p.salt, 1.5]], { cash: 100 }), 400, 'Salt 1 kg is sold by the pack, so its quantity must be a whole number.');
  await expectRefused(await saleRes(api, [[shop.p.sugar, 0.1234]], { cash: 100 }), 400, 'The quantity of Sugar loose can have at most 3 decimals.');
  const priced = await quote(api, [[shop.p.salt, 2], [shop.p.sugar, 0.5]]);
  expect(priced).toMatchObject({ id: null, number: null, total: 72, roundOff: 0 });
  expect(priced.hsn.map((h) => h.hsn)).toEqual(['1701', '2501']);
  expect(await ok(await api.get('/api/retail/sales/held'))).toEqual([]);
  const res = await saleRes(api, [[shop.p.salt, 1]], { cash: 25 });
  const text = await res.text();
  expect(res.ok(), text).toBe(true);
  expect(JSON.parse(text).number).toBe(1);
  expect(text).not.toMatch(/cost/i);
});
