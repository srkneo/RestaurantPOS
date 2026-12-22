// GE2E04a (Mahesh, 15 Dec 2026): grocery test plan section 4 (GCTR-01 to GCTR-17).
import { test, expect, type Browser, type Locator, type Page } from '@playwright/test';
import { OWNER_PASSWORD, signIn } from './support/pos';
import {
  VALID_FREE, groceryShop, openCounter, qtyOf, rs, scan, scanBox, sell, staffOf, total,
  type Product, type Shop,
} from './support/grocery';

// Section 4 runs as the cashier of a grocery shop with products P1-P6 and no discounts (plan 4 intro).
// The shared shop is only scanned into: nothing is held or saved in it. Tests that save a bill make their own shop.
let shop: Shop;
let cashier: { email: string; password: string };

test.beforeAll(async () => {
  test.setTimeout(120_000);
  shop = await groceryShop('GE2E Ctr');
  cashier = await staffOf(shop, 'cashier');
});

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
// One figure of the totals panel on the right ("Items", "MRP total", "Round off", "Discount").
const side = (page: Page, label: string) =>
  page.getByRole('complementary', { name: 'Bill total' }).locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
const rows = (page: Page) => page.locator('[data-testid^="retail-line-"]');
const row = (page: Page, p: Product) => page.getByTestId(`retail-line-${p.id}`);
const saving = (page: Page) => page.getByTestId('retail-saving');
const bar = (page: Page) => page.getByRole('region', { name: 'Last bill' });
// One row of the printed bill's totals ("Cash", "UPI", "Change", "Total").
const receiptRow = (page: Page, label: string) =>
  page.getByTestId('retail-receipt').locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
const warning = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text });

// A line: Item, Qty, MRP, Rate, Amount (columns of the lines table, in that order).
async function expectLine(page: Page, p: Product, qty: string, amount: number, mrp?: number, rate?: number) {
  const cells = row(page, p).locator('td');
  await expect(cells.nth(0)).toContainText(p.name);
  await expect(qtyOf(page, p.name)).toHaveValue(qty);
  if (mrp !== undefined) await expect(cells.nth(2)).toHaveText(rs(mrp));
  if (rate !== undefined) await expect(cells.nth(3)).toHaveText(rs(rate));
  await expect(cells.nth(4)).toHaveText(rs(amount));
}
async function expectEmptyBill(page: Page) {
  await expect(page.getByText('Scan the first item to start the bill.')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(total(page)).toHaveText(rs(0));
  for (const name of ['Take payment', 'Hold bill', 'Clear bill']) await expect(btn(page, name)).toBeDisabled();
}
// The scan box is empty again and keeps the cursor, ready for the next scan.
async function expectReady(page: Page) {
  await expect(scanBox(page)).toHaveValue('');
  await expect(scanBox(page)).toBeFocused();
}
// Presses a key (Tab or Shift+Tab) until the target has the keyboard focus.
async function tabTo(page: Page, target: Locator, key = 'Tab') {
  for (let i = 0; i < 40; i++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}
async function counter(page: Page) {
  await openCounter(page, cashier.email, cashier.password);
}

test('GCTR-01 each role lands on an empty counter with the cursor in the scan box', async ({ browser }) => {
  test.setTimeout(120_000);
  const manager = await staffOf(shop, 'manager');
  const owner = { email: shop.email, password: OWNER_PASSWORD };
  for (const user of [cashier, manager, owner]) {
    const page = await landedAs(browser, user.email, user.password);
    await expect(page.getByRole('heading', { name: 'Grocery billing', level: 1 })).toBeVisible();
    await expect(scanBox(page)).toBeFocused();
    await expect(page.getByText('Type 2*code for 2 pieces, or 0.5*code for half a kg.')).toBeVisible();
    await expectEmptyBill(page);
    await expect(side(page, 'Items')).toHaveText('0');
    await expect(side(page, 'MRP total')).toHaveText(rs(0));
    await expect(btn(page, 'Held bills (0)')).toBeEnabled();
    const discount = page.getByLabel('Shop discount');
    await expect(discount).toBeDisabled();
    await expect(discount.locator('option:checked')).toHaveText('No discount');
    await page.context().close();
  }
});
// Signs in without opening any page: the user must land on the counter by themselves.
async function landedAs(browser: Browser, email: string, password: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/retail\/billing$/, { timeout: 10_000 });
  await expect(scanBox(page)).toBeVisible({ timeout: 10_000 });
  return page;
}

test('GCTR-02 scanning the first item adds a line with MRP, rate and the saving', { tag: '@grocery-smoke' }, async ({ page }) => {
  await counter(page);
  await scan(page, '8901000000019');
  await expectLine(page, shop.p.salt, '1', 25, 28, 25);
  await expect(row(page, shop.p.salt).getByRole('button', { name: 'Remove Salt 1 kg' })).toHaveText('×');
  await expect(side(page, 'Items')).toHaveText('1');
  await expect(side(page, 'MRP total')).toHaveText(rs(28));
  await expect(total(page)).toHaveText(rs(25));
  await expect(saving(page)).toHaveText('Customer saves ₹3.00');
  await expectReady(page);
  for (const name of ['Take payment', 'Hold bill', 'Clear bill']) await expect(btn(page, name)).toBeEnabled();
});

test('GCTR-03 the same product again (also by its second barcode) adds to its line', { tag: '@grocery-smoke' }, async ({ page }) => {
  await counter(page);
  await scan(page, '8901000000033');
  await expectLine(page, shop.p.biscuits, '1', 30);
  await scan(page, '8901000000040');
  await expectLine(page, shop.p.biscuits, '2', 60);
  await expect(rows(page)).toHaveCount(1);
  await expect(side(page, 'Items')).toHaveText('1');
  await expect(side(page, 'MRP total')).toHaveText(rs(60));
  await expect(total(page)).toHaveText(rs(60));
  await expect(saving(page)).toHaveCount(0);
});

test('GCTR-04 several products, the newest on top', async ({ page }) => {
  await counter(page);
  await scan(page, '8901000000019');
  await scan(page, '8901000000026');
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toHaveAttribute('data-testid', `retail-line-${shop.p.butter.id}`);
  await expect(rows(page).nth(1)).toHaveAttribute('data-testid', `retail-line-${shop.p.salt.id}`);
  await expectLine(page, shop.p.butter, '1', 56);
  await expectLine(page, shop.p.salt, '1', 25);
  await expect(side(page, 'Items')).toHaveText('2');
  await expect(side(page, 'MRP total')).toHaveText(rs(86));
  await expect(total(page)).toHaveText(rs(81));
  await expect(saving(page)).toHaveText('Customer saves ₹5.00');
  await expect(side(page, 'Round off')).toHaveCount(0);
  await expect(side(page, 'Discount')).toHaveCount(0);
});

test('GCTR-05 a barcode typed by hand goes on with the Add button', async ({ page }) => {
  await counter(page);
  await scanBox(page).click();
  await page.keyboard.type('8901000000064');
  await btn(page, 'Add').click();
  await expectLine(page, shop.p.rice, '1', 420, 450, 420);
  await expect(total(page)).toHaveText(rs(420));
  await expect(saving(page)).toHaveText('Customer saves ₹30.00');
  await expectReady(page);
});

test('GCTR-06 a quantity with a star (3*code, 2 * code) adds that many', { tag: '@grocery-smoke' }, async ({ page }) => {
  await counter(page);
  await scan(page, '3*8901000000019');
  await expectLine(page, shop.p.salt, '3', 75);
  await expect(side(page, 'MRP total')).toHaveText(rs(84));
  await expect(saving(page)).toHaveText('Customer saves ₹9.00');
  await scan(page, '2 * 8901000000019');
  await expect(rows(page)).toHaveCount(1);
  await expectLine(page, shop.p.salt, '5', 125);
  await expect(total(page)).toHaveText(rs(125));
  await expect(saving(page)).toHaveText('Customer saves ₹15.00');
});

test('GCTR-07 a loose item by weight, found by its name', { tag: '@grocery-smoke' }, async ({ page }) => {
  await counter(page);
  await scan(page, '0.750*sugar');
  await expectLine(page, shop.p.sugar, '0.75', 33, undefined, 44);
  await scan(page, '0.5*sugar');
  await expect(rows(page)).toHaveCount(1);
  await expectLine(page, shop.p.sugar, '1.25', 55);
  await expect(total(page)).toHaveText(rs(55));
  await expect(saving(page)).toHaveCount(0);
});

test('GCTR-08 a name search with one match adds it at once, ignoring capitals', async ({ page }) => {
  await counter(page);
  await scan(page, 'RICE');
  await expectLine(page, shop.p.rice, '1', 420);
  await expect(page.getByRole('listbox', { name: 'Which product?' })).toHaveCount(0);
});

test('GCTR-09 a name search with several matches asks which product', async ({ page }) => {
  await counter(page);
  await scan(page, '1 kg');
  const pick = page.getByRole('listbox', { name: 'Which product?' });
  await expect(pick).toBeVisible();
  await expect(pick.getByRole('option', { name: 'Salt 1 kg · ₹25.00', exact: true })).toBeVisible();
  await expect(pick.getByRole('option', { name: 'Detergent 1 kg · ₹130.00', exact: true })).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await pick.getByRole('option', { name: 'Detergent 1 kg · ₹130.00', exact: true }).click();
  await expectLine(page, shop.p.detergent, '1', 130);
  await expect(pick).toHaveCount(0);
  await scan(page, '2*1 kg');
  await pick.getByRole('option', { name: 'Salt 1 kg · ₹25.00', exact: true }).click();
  await expectLine(page, shop.p.salt, '2', 50);
  await expect(total(page)).toHaveText(rs(180));
});

test('GCTR-10 an unknown barcode shows a clear message and adds nothing (neg)', { tag: '@grocery-smoke' }, async ({ page }) => {
  await counter(page);
  await scan(page, '8901000000019');
  await expect(total(page)).toHaveText(rs(25));
  await scan(page, VALID_FREE);
  await expect(warning(page, `Nothing found for ${VALID_FREE}.`)).toBeVisible();
  await expectReady(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(total(page)).toHaveText(rs(25));
  await scan(page, '8901000000026');
  await expect(warning(page, 'Nothing found')).toHaveCount(0);
  await expect(total(page)).toHaveText(rs(81));
});

test('GCTR-11 wrong star quantities add no line; above 9999 the save is refused (neg)', async ({ page }) => {
  test.setTimeout(120_000);
  const own = await groceryShop('GE2E Ctr');
  const user = await staffOf(own, 'cashier');
  await openCounter(page, user.email, user.password);
  const cases: Array<[string, string]> = [
    ['1.5*8901000000019', 'Salt 1 kg is sold in whole packs.'],
    ['0*8901000000019', 'Nothing found for 0*8901000000019.'],
    ['10000*8901000000019', 'Check the quantity of Salt 1 kg.'],
    ['0.0005*sugar', 'Nothing found for 0.0005*sugar.'],
    ['-2*8901000000019', 'Nothing found for -2*8901000000019.'],
  ];
  for (const [typed, message] of cases) {
    await scan(page, typed);
    await expect(warning(page, message)).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
  }
  await expectEmptyBill(page);

  // Step 6: 9999 is allowed. GAP03b: one more scan is refused on the screen and the line stays at 9999.
  await scan(page, '9999*8901000000019');
  await expectLine(page, own.p.salt, '9999', 249975);
  await scan(page, '8901000000019');
  await expect(warning(page, 'Check the quantity of Salt 1 kg.')).toBeVisible();
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('9999');
  await expect(rows(page)).toHaveCount(1);
  // The server still refuses more than 9999 when it is sent straight to it (API, neg).
  const over = await own.api.post('/api/retail/sales', { data: { lines: [{ productId: own.p.salt.id, quantity: 10000 }], cash: 250000 } });
  expect(over.status()).toBe(400);
  expect((await over.json()).message).toBe('Enter a quantity of Salt 1 kg between 0 and 9999.');
  // No bill was saved: the next bill of this business is still bill 1.
  expect((await sell(own.api, [[own.p.salt, 1]])).number).toBe(1);
});

test('GCTR-12 changing the quantity on a line updates the amount, round off and total', async ({ page }) => {
  await counter(page);
  await scan(page, '8901000000019');
  await qtyOf(page, 'Salt 1 kg').fill('4');
  await expectLine(page, shop.p.salt, '4', 100);
  await expect(total(page)).toHaveText(rs(100));
  await expect(saving(page)).toHaveText('Customer saves ₹12.00');

  await btn(page, 'Clear bill').click();
  await scan(page, 'sugar');
  await qtyOf(page, 'Sugar loose').fill('0.333');
  await expect(row(page, shop.p.sugar).locator('td').nth(4)).toHaveText(rs(14.65));
  // GAP03b: ₹14.65 at MRP rounds down to ₹14, never above the MRP total.
  await expect(side(page, 'Round off')).toHaveText(/^(-₹0\.65|₹-0\.65)$/);
  await expect(total(page)).toHaveText(rs(14));
  await expect(saving(page)).toHaveText('Customer saves ₹0.65');
});

test('GCTR-13 wrong line quantities are refused and the line keeps its last good quantity (neg)', async ({ page }) => {
  await counter(page);
  await scan(page, '8901000000019');
  await scan(page, 'sugar');
  await expect(total(page)).toHaveText(rs(69));
  const salt = qtyOf(page, 'Salt 1 kg');
  const cases: Array<[Locator, string, string]> = [
    [salt, '1.5', 'Salt 1 kg is sold in whole packs.'],
    [salt, '0', 'Check the quantity of Salt 1 kg.'],
    [salt, '', 'Check the quantity of Salt 1 kg.'],
    [salt, '10000', 'Check the quantity of Salt 1 kg.'],
    [salt, '-2', 'Check the quantity of Salt 1 kg.'],
    [qtyOf(page, 'Sugar loose'), '0.3333', 'Use at most 3 decimals for Sugar loose.'],
  ];
  for (const [box, typed, message] of cases) {
    await box.fill(typed);
    await expect(warning(page, message)).toBeVisible();
    await expect(row(page, shop.p.salt).locator('td').nth(4)).toHaveText(rs(25));
    await expect(row(page, shop.p.sugar).locator('td').nth(4)).toHaveText(rs(44));
    await expect(total(page)).toHaveText(rs(69));
  }
});

test('GCTR-14 the × button removes a line at once', async ({ page }) => {
  await counter(page);
  // Wait for each scan to show its line before the next step, so a slow screen cannot drop a scan.
  await scan(page, '8901000000019');
  await expect(rows(page)).toHaveCount(1);
  await scan(page, '8901000000026');
  await expect(rows(page)).toHaveCount(2);
  await expect(total(page)).toHaveText(rs(81));
  await page.getByRole('button', { name: 'Remove Butter 100 g' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(side(page, 'Items')).toHaveText('1');
  await expect(total(page)).toHaveText(rs(25));
  await expect(scanBox(page)).toBeFocused();
  await page.getByRole('button', { name: 'Remove Salt 1 kg' }).click();
  await expectEmptyBill(page);
  await expect(scanBox(page)).toBeFocused();
});

test('GCTR-15 Clear bill empties the bill at once and saves nothing', async ({ page }) => {
  await counter(page);
  for (const code of ['8901000000019', '8901000000026', '8901000000057']) {
    const done = page.waitForResponse((r) => r.url().includes('/api/retail/products/code/') && r.request().method() === 'GET');
    await scan(page, code);
    await done;
  }
  await expect(rows(page)).toHaveCount(3);
  await btn(page, 'Clear bill').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectEmptyBill(page);
  await expect(page.getByLabel('Shop discount')).toHaveValue('');
  await expect(scanBox(page)).toBeFocused();
  await expect(btn(page, 'Held bills (0)')).toBeVisible();
});

test('GCTR-16 a whole bill with the keyboard only', async ({ page }) => {
  test.setTimeout(120_000);
  const own = await groceryShop('GE2E Ctr');
  const user = await staffOf(own, 'cashier');
  await openCounter(page, user.email, user.password);
  // 1. The scanner types the code and presses Enter (no mouse).
  await scan(page, '8901000000019');
  await scan(page, '8901000000026');
  await expect(total(page)).toHaveText(rs(81));
  // 2. Tab to Take payment, Enter.
  await tabTo(page, btn(page, 'Take payment'));
  await page.keyboard.press('Enter');
  const pay = page.getByRole('dialog', { name: 'Take ₹81.00' });
  await expect(pay).toBeVisible();
  // 3. Type 100 in Cash, Tab to Save bill, Enter.
  await tabTo(page, pay.getByLabel('Cash', { exact: true }));
  await page.keyboard.type('100');
  await expect(page.getByTestId('retail-pay-check')).toHaveText('Give back ₹19.00');
  await tabTo(page, pay.getByRole('button', { name: 'Save bill' }));
  await page.keyboard.press('Enter');
  const last = bar(page);
  await expect(last).toBeVisible({ timeout: 10_000 });
  await expect(last.getByText('Give back ₹19.00', { exact: true })).toBeVisible();
  // 4. Next customer sits just before the scan box, so Shift+Tab reaches it from there.
  await tabTo(page, last.getByRole('button', { name: 'Next customer' }), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(last).toHaveCount(0);
  await expect(scanBox(page)).toBeFocused();
});

test('GCTR-17 cash with change, the last-bill bar and the bill', { tag: '@grocery-smoke' }, async ({ page }) => {
  test.setTimeout(120_000);
  const own = await groceryShop('GE2E Ctr');
  const user = await staffOf(own, 'cashier');
  await openCounter(page, user.email, user.password);
  await scan(page, '8901000000019');
  await scan(page, '8901000000026');
  await btn(page, 'Take payment').click();
  const pay = page.getByRole('dialog', { name: 'Take ₹81.00' });
  await expect(pay.getByLabel('Cash', { exact: true })).toBeVisible();
  await expect(pay.getByLabel('UPI', { exact: true })).toBeVisible();
  await expect(pay.getByRole('button', { name: 'All cash' })).toBeVisible();
  await expect(pay.getByRole('button', { name: 'All UPI' })).toBeVisible();
  await expect(page.getByTestId('retail-pay-check')).toHaveText('₹81.00 more is needed.');
  await pay.getByLabel('Cash', { exact: true }).fill('100');
  await expect(page.getByTestId('retail-pay-check')).toHaveText('Give back ₹19.00');
  await pay.getByRole('button', { name: 'Save bill' }).click();
  await expect(pay).toHaveCount(0);
  await expect(bar(page).getByText('Bill 1 paid: ₹81.00', { exact: true })).toBeVisible();
  await expect(bar(page).getByText('Give back ₹19.00', { exact: true })).toBeVisible();
  await expect(bar(page).getByRole('button', { name: 'Print bill' })).toBeVisible();
  await expect(bar(page).getByRole('button', { name: 'Next customer' })).toBeVisible();
  await expect(receiptRow(page, 'Cash')).toHaveText(rs(100));
  await expect(receiptRow(page, 'Change')).toHaveText(rs(19));
  await expect(page.getByTestId('retail-saved')).toHaveText('You saved ₹5.00 on MRP ₹86.00');
  await expect(page.getByText('Scan the first item to start the bill.')).toBeVisible();
  await expect(scanBox(page)).toBeFocused();
});
