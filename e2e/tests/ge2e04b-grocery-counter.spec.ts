// GE2E04b (Mahesh, 15 Dec 2026): grocery test plan section 4 (GCTR-18 to GCTR-32).
import { test, expect, type Page } from '@playwright/test';
import { OWNER_PASSWORD, ok, signIn } from './support/pos';
import { newBusiness } from './support/biz';
import {
  changeProduct, groceryShop, hold, openCounter, payOnScreen, rs, scan, scanBox, sell, staffOf, total, type Lines, type Shop,
} from './support/grocery';

// Every test here saves or holds bills, so each one makes its own grocery shop (P1-P6, no discounts) and cashier.
// holds: bills held through the API before the counter opens (each a list of [product, quantity]).
async function shopAndCounter(page: Page, holds: (shop: Shop) => Lines[] = () => []) {
  const shop = await groceryShop('GE2E Ctr');
  const cashier = await staffOf(shop, 'cashier');
  for (const lines of holds(shop)) await hold(shop.api, lines);
  await openCounter(page, cashier.email, cashier.password);
  return { shop, cashier };
}

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const payDialog = (page: Page) => page.getByRole('dialog', { name: /^Take ₹/ });
const heldDialog = (page: Page) => page.getByRole('dialog', { name: 'Held bills' });
const bar = (page: Page) => page.getByRole('region', { name: 'Last bill' });
const receipt = (page: Page) => page.getByTestId('retail-receipt');
const rows = (page: Page) => page.locator('[data-testid^="retail-line-"]');
const check = (page: Page) => page.getByTestId('retail-pay-check');
// One row of the printed bill's totals ("Cash", "UPI", "Change", "Total").
const receiptRow = (page: Page, label: string) =>
  receipt(page).locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
const heldList = (shop: Shop) => shop.api.get('/api/retail/sales/held');

const scanAll = async (page: Page, codes: string[]) => {
  for (const code of codes) {
    const done = page.waitForResponse((r) => r.url().includes('/api/retail/products/code/') && r.request().method() === 'GET');
    await scan(page, code);
    await done;
  }
};
async function openHeldBills(page: Page, count: number) {
  await btn(page, `Held bills (${count})`).click();
  await expect(heldDialog(page)).toBeVisible();
  return heldDialog(page);
}
// Take payment, All cash, Save bill: the window answers with this refusal and nothing is saved.
async function refusedAllCash(page: Page, message: string) {
  await btn(page, 'Take payment').click();
  await payDialog(page).getByRole('button', { name: 'All cash' }).click();
  await payDialog(page).getByRole('button', { name: 'Save bill' }).click();
  await expect(payDialog(page).getByRole('alert')).toHaveText(message);
}

test.beforeEach(() => test.setTimeout(120_000));

test('GCTR-18 All cash and All UPI fill one box and empty the other', async ({ page }) => {
  await shopAndCounter(page);
  await scanAll(page, ['8901000000019', '8901000000026']);
  await btn(page, 'Take payment').click();
  const pay = payDialog(page);
  await pay.getByRole('button', { name: 'All cash' }).click();
  const cash = pay.getByLabel('Cash', { exact: true });
  const upi = pay.getByLabel('UPI', { exact: true });
  await expect(cash).toHaveValue('81');
  await expect(upi).toHaveValue('');
  await expect(check(page)).toHaveText('Give back ₹0.00');
  await pay.getByRole('button', { name: 'All UPI' }).click();
  await expect(upi).toHaveValue('81');
  await expect(cash).toHaveValue('');
  await expect(check(page)).toHaveText('Give back ₹0.00');
  await pay.getByRole('button', { name: 'Save bill' }).click();
  await expect(bar(page).getByText('Bill 1 paid: ₹81.00', { exact: true })).toBeVisible();
  await expect(bar(page).getByText(/Give back/)).toHaveCount(0);
  await expect(receiptRow(page, 'UPI')).toHaveText(rs(81));
  for (const label of ['Cash', 'Change']) await expect(receiptRow(page, label)).toHaveCount(0);
});

test('GCTR-19 split cash and UPI, no card option', { tag: '@grocery-smoke' }, async ({ page }) => {
  await shopAndCounter(page);
  await scanAll(page, ['8901000000033', '8901000000033', '8901000000057']);
  await expect(total(page)).toHaveText(rs(190));
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹10.00');
  await btn(page, 'Take payment').click();
  const pay = payDialog(page);
  await pay.getByLabel('UPI', { exact: true }).fill('100');
  await pay.getByLabel('Cash', { exact: true }).fill('100');
  await expect(check(page)).toHaveText('Give back ₹10.00');
  await expect(pay.getByText(/card/i)).toHaveCount(0);
  await pay.getByRole('button', { name: 'Save bill' }).click();
  await expect(receipt(page)).toBeVisible({ timeout: 10_000 });
  for (const [label, amount] of [['Cash', 100], ['UPI', 100], ['Change', 10], ['Total', 190]] as const) {
    await expect(receiptRow(page, label)).toHaveText(rs(amount));
  }
});

test('GCTR-20 wrong amounts in the payment window are refused and nothing is saved (neg)', async ({ page }) => {
  const { shop } = await shopAndCounter(page);
  await scanAll(page, ['8901000000033', '8901000000033', '8901000000057']);
  await btn(page, 'Take payment').click();
  const pay = payDialog(page);
  const cash = pay.getByLabel('Cash', { exact: true });
  const upi = pay.getByLabel('UPI', { exact: true });
  const cases: Array<[string, string, string]> = [
    ['', '200', 'UPI cannot be more than the bill.'],
    ['', '190.50', 'UPI cannot be more than the bill.'],
    ['150', '', '₹40.00 more is needed.'],
    ['abc', '', 'Type amounts in numbers.'],
    ['-10', '', 'Type amounts in numbers.'],
    ['', '', '₹190.00 more is needed.'],
  ];
  for (const [cashText, upiText, message] of cases) {
    await cash.fill(cashText);
    await upi.fill(upiText);
    await expect(check(page)).toHaveText(message);
    await pay.getByRole('button', { name: 'Save bill' }).click();
    await expect(pay.getByRole('alert')).toHaveText(message);
  }
  await pay.getByRole('button', { name: 'Cancel' }).click();
  await expect(pay).toHaveCount(0);
  await expect(rows(page)).toHaveCount(2);
  await expect(total(page)).toHaveText(rs(190));
  // Nothing was saved: the next bill of this business is still bill 1.
  expect((await sell(shop.api, [[shop.p.salt, 1]])).number).toBe(1);
});

test('GCTR-21 Next customer, and bill numbers go up by one', async ({ page }) => {
  await shopAndCounter(page);
  await scan(page, '8901000000019');
  await payOnScreen(page, { cash: 25 });
  await expect(bar(page).getByText('Bill 1 paid: ₹25.00', { exact: true })).toBeVisible();
  // 1. The cursor is already in the scan box: the next scan starts the new bill while the bar still shows.
  await expect(scanBox(page)).toBeFocused();
  await scan(page, '8901000000064');
  await expect(rows(page)).toHaveCount(1);
  await expect(bar(page)).toBeVisible();
  // 2. Next customer hides the bar; the Rice line stays.
  await bar(page).getByRole('button', { name: 'Next customer' }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(total(page)).toHaveText(rs(420));
  // 3. Pay the Rice bill.
  await btn(page, 'Take payment').click();
  await payDialog(page).getByRole('button', { name: 'All cash' }).click();
  await payDialog(page).getByRole('button', { name: 'Save bill' }).click();
  await expect(bar(page).getByText('Bill 2 paid: ₹420.00', { exact: true })).toBeVisible();
});

test('GCTR-22 Print bill prints only the narrow bill', async ({ page }) => {
  // window.print is stubbed: it records the call and whether the print-only class was on the page at that moment.
  await page.addInitScript(() => {
    const w = window as unknown as { printed: boolean[]; print: () => void };
    w.printed = [];
    w.print = () => { w.printed.push(document.body.classList.contains('retail-printing')); };
  });
  const { shop } = await shopAndCounter(page);
  await scanAll(page, ['8901000000019', '8901000000026']);
  await payOnScreen(page, { cash: 100 });
  await bar(page).getByRole('button', { name: 'Print bill' }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: boolean[] }).printed)).toEqual([true]);

  // The print preview: print media with the class the counter sets around window.print.
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.body.classList.add('retail-printing'));
  await expect(receipt(page)).toBeVisible();
  for (const text of [shop.name, 'Tax invoice', 'Salt 1 kg', 'Butter 100 g', rs(81)]) await expect(receipt(page)).toContainText(text);
  // GAP02b: the first bill of the year at this shop, with the prefix and the financial year.
  await expect(receipt(page)).toContainText(/Bill no\. INV\/\d{2}-\d{2}\/1 ·/);
  for (const screenPart of [scanBox(page), page.getByRole('navigation', { name: 'Main' }), btn(page, 'Print bill'), btn(page, 'Take payment')]) {
    await expect(screenPart).toBeHidden();
  }
  // After the print window closes the counter is as it was.
  await page.evaluate(() => document.body.classList.remove('retail-printing'));
  await page.emulateMedia({ media: 'screen' });
  await expect(scanBox(page)).toBeVisible();
  await expect(bar(page).getByText('Bill 1 paid: ₹81.00', { exact: true })).toBeVisible();
});

test('GCTR-23 Hold bill parks the bill and empties the counter', { tag: '@grocery-smoke' }, async ({ page }) => {
  await shopAndCounter(page);
  await scanAll(page, ['8901000000019', '8901000000026']);
  await btn(page, 'Hold bill').click();
  await expect(page.getByText('Bill held as Held bill 1.', { exact: true })).toBeVisible();
  await expect(page.getByText('Scan the first item to start the bill.')).toBeVisible();
  await expect(total(page)).toHaveText(rs(0));
  await expect(btn(page, 'Held bills (1)')).toBeVisible();
  await expect(btn(page, 'Hold bill')).toBeDisabled();
});

test('GCTR-24 serve the next customer, then open the held bill and pay it', { tag: '@grocery-smoke' }, async ({ page }) => {
  const { shop } = await shopAndCounter(page, (s) => [[[s.p.salt, 1], [s.p.butter, 1]]]);
  // 1. The next customer's Rice.
  await scan(page, '8901000000064');
  await payOnScreen(page, { cash: 500 });
  await expect(bar(page).getByText('Bill 1 paid: ₹420.00', { exact: true })).toBeVisible();
  await expect(bar(page).getByText('Give back ₹80.00', { exact: true })).toBeVisible();
  await expect(btn(page, 'Held bills (1)')).toBeVisible();
  // 2. The held bills window.
  const held = await openHeldBills(page, 1);
  const line = held.getByRole('listitem').filter({ hasText: 'Held bill 1: 2 items, ₹81.00' });
  for (const name of ['Open', 'Delete']) await expect(line.getByRole('button', { name })).toBeVisible();
  await expect(held.getByRole('button', { name: 'Close' }).last()).toBeVisible();
  // 3. Open puts Salt and Butter back on the bill.
  await line.getByRole('button', { name: 'Open' }).click();
  await expect(held).toHaveCount(0);
  await expect(rows(page)).toHaveCount(2);
  await expect(total(page)).toHaveText(rs(81));
  await expect(page.getByText('Held bill opened', { exact: true })).toBeVisible();
  // 4. Pay it.
  await payOnScreen(page, { cash: 81 });
  await expect(btn(page, 'Held bills (0)')).toBeVisible();
  await expect(page.getByText('Held bill opened', { exact: true })).toHaveCount(0);
});

test('GCTR-25 a held bill cannot be opened over another bill (neg)', async ({ page }) => {
  const { shop } = await shopAndCounter(page, (s) => [[[s.p.salt, 1], [s.p.butter, 1]]]);
  await scan(page, '8901000000057');
  const held = await openHeldBills(page, 1);
  await held.getByRole('button', { name: 'Open' }).click();
  await expect(held).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: 'Finish or hold the current bill first.' })).toBeVisible();
  await expect(rows(page)).toHaveAttribute('data-testid', `retail-line-${shop.p.detergent.id}`);
  await expect(total(page)).toHaveText(rs(130));
  expect(await ok(await heldList(shop))).toHaveLength(1);
});

test('GCTR-26 holding a reopened bill again updates the same held bill', async ({ page }) => {
  const { shop } = await shopAndCounter(page, (s) => [[[s.p.salt, 1], [s.p.butter, 1]]]);
  await (await openHeldBills(page, 1)).getByRole('button', { name: 'Open' }).click();
  // Wait for the held bill's two lines, then for the scanned line, before the next step.
  await expect(rows(page)).toHaveCount(2);
  await scan(page, '8901000000057');
  await expect(rows(page)).toHaveCount(3);
  await expect(total(page)).toHaveText(rs(211));
  await btn(page, 'Hold bill').click();
  await expect(btn(page, 'Held bills (1)')).toBeVisible();
  const held = await openHeldBills(page, 1);
  await expect(held.getByRole('listitem')).toHaveCount(1);
  await expect(held.getByRole('listitem')).toHaveText(/: 3 items, ₹211\.00/);
});

test('GCTR-27 Delete removes held bills at once', async ({ page }) => {
  const { shop } = await shopAndCounter(page, (s) => [[[s.p.salt, 1]], [[s.p.butter, 1]]]);
  const held = await openHeldBills(page, 2);
  await held.getByRole('listitem').first().getByRole('button', { name: 'Delete' }).click();
  await expect(held.getByRole('listitem')).toHaveCount(1);
  await expect(btn(page, 'Held bills (1)')).toBeAttached();
  await held.getByRole('listitem').first().getByRole('button', { name: 'Delete' }).click();
  await expect(held.getByText('No bills are on hold.')).toBeVisible();
  await held.getByRole('button', { name: 'Close' }).last().click();
  await expect(btn(page, 'Held bills (0)')).toBeVisible();
  expect(await ok(await heldList(shop))).toHaveLength(0);
});

test('GCTR-28 at most 20 bills can be held (neg)', async ({ page }) => {
  await shopAndCounter(page, (s) => Array.from({ length: 20 }, (): Lines => [[s.p.butter, 1]]));
  await expect(btn(page, 'Held bills (20)')).toBeVisible();
  await scan(page, '8901000000019');
  await btn(page, 'Hold bill').click();
  await expect(page.getByRole('alert').filter({ hasText: 'At most 20 bills can be held. Pay or remove one first.' })).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await expect(btn(page, 'Held bills (20)')).toBeVisible();
  // After one held bill is deleted, Hold bill works.
  const held = await openHeldBills(page, 20);
  await held.getByRole('listitem').first().getByRole('button', { name: 'Delete' }).click();
  await expect(held.getByRole('listitem')).toHaveCount(19);
  await held.getByRole('button', { name: 'Close' }).last().click();
  await btn(page, 'Hold bill').click();
  await expect(page.getByText(/^Bill held as .+\.$/)).toBeVisible();
  await expect(btn(page, 'Held bills (20)')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test('GCTR-29 the same held bill at two counters is paid only once (neg)', async ({ page, browser }) => {
  const { shop } = await shopAndCounter(page, (s) => [[[s.p.salt, 1], [s.p.butter, 1]]]);
  const manager = await staffOf(shop, 'manager');
  const pageB = await (await browser.newContext()).newPage();
  await openCounter(pageB, manager.email, manager.password);
  // 1. Both counters open the same held bill.
  for (const p of [page, pageB]) await (await openHeldBills(p, 1)).getByRole('button', { name: 'Open' }).click();
  // 2. A saves it. 3. B is refused.
  await payOnScreen(page, { cash: 81 });
  await expect(bar(page).getByText('Bill 1 paid: ₹81.00', { exact: true })).toBeVisible();
  await refusedAllCash(pageB, 'This held bill is already paid.');
  // 4. A new held bill: B opens it, A deletes it, then B's save is refused.
  await hold(shop.api, [[shop.p.rice, 1]]);
  await payDialog(pageB).getByRole('button', { name: 'Cancel' }).click();
  await btn(pageB, 'Clear bill').click();
  await (await openHeldBills(pageB, 1)).getByRole('button', { name: 'Open' }).click();
  await expect(total(pageB)).toHaveText(rs(420));
  // A's bill is empty after paying; its count was read when it paid (0), the list is read again on opening.
  const heldA = await openHeldBills(page, 0);
  await heldA.getByRole('listitem').first().getByRole('button', { name: 'Delete' }).click();
  await expect(heldA.getByText('No bills are on hold.')).toBeVisible();
  await refusedAllCash(pageB, 'This held bill was not found.');
  // No second bill was saved: the next bill is bill 2.
  expect((await sell(shop.api, [[shop.p.salt, 1]])).number).toBe(2);
  await pageB.context().close();
});

test('GCTR-30 a price change or a product switched off while on the bill (neg)', async ({ page }) => {
  const { shop } = await shopAndCounter(page, (s) => [[[s.p.salt, 1], [s.p.butter, 1]]]);
  // 1. The owner changes Salt's selling price from 25 to 26 (after the counter loaded).
  await ok(await changeProduct(shop.api, shop.p.salt, { sellingPrice: 26 }));
  // 2. GAP01b: the held bill opens at today's price and says so.
  await (await openHeldBills(page, 1)).getByRole('button', { name: 'Open' }).click();
  await expect(page.getByTestId(`retail-line-${shop.p.salt.id}`).locator('td').nth(3)).toHaveText(rs(26));
  await expect(page.getByRole('alert')).toHaveText("Prices changed since this bill was held. It now has today's prices.");
  await expect(total(page)).toHaveText(rs(82));
  // 3. The price changes again while the bill is on screen: Take payment asks for today's total and says why.
  await ok(await changeProduct(shop.api, shop.p.salt, { sellingPrice: 27 }));
  await btn(page, 'Take payment').click();
  const pay = page.getByRole('dialog', { name: `Take ${rs(83)}` });
  await expect(pay.getByTestId('retail-price-note')).toHaveText("Prices changed since these items were scanned. The bill now has today's prices.");
  await expect(total(page)).toHaveText(rs(83));
  await pay.getByLabel('Cash', { exact: true }).fill('100');
  await expect(check(page)).toHaveText('Give back ₹17.00');
  await pay.getByRole('button', { name: 'Save bill' }).click();
  await expect(bar(page).getByText('Bill 1 paid: ₹83.00', { exact: true })).toBeVisible();
  await expect(receiptRow(page, 'Change')).toHaveText(rs(17));
  // 4. Detergent is switched off after it was scanned: the pay window stays shut and the server's message shows.
  await scan(page, '8901000000057');
  await ok(await changeProduct(shop.api, shop.p.detergent, { isActive: false }));
  await btn(page, 'Take payment').click();
  await expect(page.getByRole('alert')).toHaveText('A product on this bill is no longer on sale. Remove it and scan again.');
  await expect(payDialog(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove Detergent 1 kg' }).click();
  await expect(page.getByText('Scan the first item to start the bill.')).toBeVisible();
});

test('GCTR-31 the counter works in one column on a phone', { tag: '@grocery-smoke' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shopAndCounter(page);
  await scanAll(page, ['8901000000019', '8901000000026', '8901000000064']);
  await expect(rows(page)).toHaveCount(3);
  // The totals panel is below the lines instead of on the right.
  const lines = await page.getByRole('region', { name: 'Items on this bill' }).boundingBox();
  const side = await page.getByRole('complementary', { name: 'Bill total' }).boundingBox();
  expect(side!.y).toBeGreaterThanOrEqual(lines!.y + lines!.height - 1);
  // Nothing is cut off: the page itself does not scroll sideways (only the lines table may).
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const name of ['Take payment', 'Hold bill', 'Held bills (0)', 'Clear bill']) {
    await btn(page, name).scrollIntoViewIfNeeded();
    await expect(btn(page, name)).toBeInViewport();
  }
  await expect(total(page)).toHaveText(rs(501));
  await expect(page.getByLabel('Shop discount')).toBeVisible();
  // The payment window fits the screen with Cash and UPI side by side.
  await btn(page, 'Take payment').click();
  const box = await payDialog(page).boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  const cash = await payDialog(page).getByLabel('Cash', { exact: true }).boundingBox();
  const upi = await payDialog(page).getByLabel('UPI', { exact: true }).boundingBox();
  expect(Math.abs(cash!.y - upi!.y)).toBeLessThan(2);
  expect(upi!.x).toBeGreaterThan(cash!.x + cash!.width - 1);
});

test('GCTR-32 who can use the counter; switched off; other shop (neg)', async ({ page, browser }) => {
  const { shop, cashier } = await shopAndCounter(page);
  const manager = await staffOf(shop, 'manager');
  const kitchen = await staffOf(shop, 'kitchen');
  // 1. Cashier, manager and owner open Grocery billing from the top menu.
  for (const user of [cashier, manager, { email: shop.email, password: OWNER_PASSWORD }]) {
    const p = await (await browser.newContext()).newPage();
    await signIn(p, user.email, user.password);
    await p.goto('/help');
    const nav = p.getByRole('navigation', { name: 'Main' });
    await expect(nav.getByText('Grocery billing').first()).toBeVisible({ timeout: 10_000 });
    // With Khata (RTL08d) Grocery billing is a group that opens a short list; alone it is a plain link.
    const group = nav.getByRole('button', { name: 'Grocery billing' });
    if (await group.count()) await group.click();
    await nav.getByRole('link', { name: 'Grocery billing', exact: true }).click();
    await expect(scanBox(p)).toBeVisible({ timeout: 10_000 });
    await p.context().close();
  }
  // 2. Kitchen staff: no menu item and the counter does not open.
  // A grocery shop has no kitchen or tables, so the kitchen user's Main nav has no links (empty, 0px tall).
  const k = await (await browser.newContext()).newPage();
  await signIn(k, kitchen.email, kitchen.password);
  const caps = k.waitForResponse((r) => r.url().includes('/api/me/capabilities') && r.request().method() === 'GET');
  await k.goto('/help');
  await caps;
  await expect(k.getByRole('heading', { name: 'Help', level: 1 })).toBeVisible();
  await expect(k.getByRole('banner')).toBeVisible();
  await expect(k.getByRole('navigation', { name: 'Main' }).getByText('Grocery billing')).toHaveCount(0);
  await k.goto('/retail/billing');
  await expect(k.getByText('You do not have access to this page.')).toBeVisible();
  await expect(scanBox(k)).toHaveCount(0);
  await k.context().close();
  // 3. A restaurant business without grocery billing (message from fix task FIX01).
  const restaurant = await newBusiness('GE2E Ctr Rest', { type: 'restaurant' });
  const r = await (await browser.newContext()).newPage();
  await signIn(r, restaurant.email, OWNER_PASSWORD);
  await r.goto('/retail/billing');
  await expect(r.getByRole('alert').filter({ hasText: 'Grocery billing is not switched on for this shop.' })).toBeVisible({ timeout: 10_000 });
  await expect(r.getByRole('heading', { name: 'Grocery billing', level: 1 })).toHaveCount(0);
  await expect(scanBox(r)).toHaveCount(0);
  await r.context().close();
  // 4. A bill held in this shop is not visible in another grocery shop.
  await hold(shop.api, [[shop.p.salt, 1]]);
  const other = await groceryShop('GE2E Ctr Other', { products: ['salt'] });
  const o = await (await browser.newContext()).newPage();
  await openCounter(o, other.email, OWNER_PASSWORD);
  await expect(btn(o, 'Held bills (0)')).toBeVisible();
  await expect((await openHeldBills(o, 0)).getByText('No bills are on hold.')).toBeVisible();
  expect(await ok(await heldList(other))).toHaveLength(0);
  await o.context().close();
});
