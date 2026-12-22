import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { OWNER_PASSWORD, ok, signIn } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, sell, stockOf, staffOf, type Bill, type Shop } from './support/grocery';

// GE2E10 (Mahesh, 15 Dec 2026): grocery test plan section 10 (GRET-01 to GRET-21).
// Returns: Products & stock > Returns (/retail/returns), owner and manager only (RTL08a server, RTL08b khata, RTL08c screen).
// The plan's bills R1 to R6 are made through the API in a fresh shop per test; lines keep the plan's order (position 1, 2, 3).

type BillKey = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6';
async function bill(shop: Shop, key: BillKey): Promise<Bill> {
  const { salt, butter, biscuits, detergent, sugar, rice } = shop.p;
  switch (key) {
    case 'R1': return sell(shop.api, [[salt, 4], [butter, 2], [biscuits, 3]]); // ₹302.00 cash
    case 'R2': return sell(shop.api, [[detergent, 1], [biscuits, 3]], { discountId: shop.d.staff.id }); // ₹198.00 cash
    case 'R3': return sell(shop.api, [[sugar, 2.5]]); // ₹110.00 cash
    case 'R4': return sell(shop.api, [[rice, 1], [butter, 1]], { cash: 276, upi: 200 }); // ₹476.00
    case 'R5': return sell(shop.api, [[salt, 2], [biscuits, 1]], { cash: 50, upi: 30 }); // ₹80.00
    default: return sell(shop.api, [[detergent, 2], [biscuits, 2]], { cash: 120, khata: 200, customerId: shop.c.ramesh.id }); // ₹320.00
  }
}
// A return straight through the API (setup for "after GRET-xx" states).
function giveBackRes(api: APIRequestContext, number: number | null, lines: Array<[number, number]>, refund = 'cash', reason = 'Damaged') {
  return api.post(`/api/retail/returns/bill/${number}`, { data: { lines: lines.map(([position, quantity]) => ({ position, quantity })), refund, reason } });
}
const giveBack = async (api: APIRequestContext, number: number | null, lines: Array<[number, number]>, refund = 'cash') =>
  ok(await giveBackRes(api, number, lines, refund));
const returnsOf = async (api: APIRequestContext) => ok(await api.get('/api/retail/returns')) as Promise<Array<{ amount: number }>>;

const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const qtyBox = (page: Page, name: string) => page.getByLabel(`Quantity of ${name} that came back`);
const lineRow = (page: Page, position: number) => page.getByTestId(`retail-return-line-${position}`);
const about = (page: Page) => page.getByTestId('retail-return-about');
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
const listRows = (page: Page) => page.locator('tbody tr');

async function openReturns(page: Page, email: string, password = OWNER_PASSWORD) {
  await signIn(page, email, password);
  await page.goto('/retail/returns');
  await expect(page.getByRole('button', { name: 'Take a return' })).toBeVisible({ timeout: 10_000 });
}
// Take a return (when on the list) and find the bill by its number.
async function find(page: Page, number: number | string | null) {
  const box = page.getByLabel('Bill number');
  if (!(await box.isVisible())) await page.getByRole('button', { name: 'Take a return' }).click();
  await box.fill(String(number));
  await page.getByRole('button', { name: 'Find bill' }).click();
}
async function found(page: Page, number: number | null) {
  await find(page, number);
  // GAP02b: the bill line shows the printed number, like INV/26-27/5.
  await expect(page.getByTestId('retail-return-bill')).toContainText(new RegExp(`Bill [A-Z0-9]{1,3}/\\d{2}-\\d{2}/${number},`));
}
async function fillReturn(page: Page, qty: Record<string, string>, reason: string, refund = 'Cash') {
  for (const [name, value] of Object.entries(qty)) await qtyBox(page, name).fill(value);
  await page.getByLabel('Reason').fill(reason);
  await radio(page, refund).check();
}
const saveReturn = (page: Page) => page.getByRole('button', { name: 'Save return' }).click();
async function expectRefusedOnScreen(page: Page, text: string) {
  await saveReturn(page);
  await expect(page.getByRole('alert')).toHaveText(text);
}

test('GRET-01 Returns screen with nothing returned yet', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  await signIn(page, shop.email, OWNER_PASSWORD);
  await mainNav(page).getByRole('button', { name: 'Products & stock', exact: true }).click();
  await mainNav(page).getByRole('link', { name: 'Returns', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Returns', exact: true })).toBeVisible();
  await expect(page.getByText('Goods a customer brought back from a paid bill. Stock comes back in.')).toBeVisible();
  await expect(page.getByText('No returns yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take a return' })).toBeVisible();
});

test('GRET-02 find a paid cash bill by its number', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const r1 = await bill(shop, 'R1');
  await openReturns(page, shop.email);
  await page.getByRole('button', { name: 'Take a return' }).click();
  await expect(page.getByRole('heading', { name: 'Take a return' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to returns' })).toBeVisible();
  await expect(page.getByText('The bill number is printed at the top of the receipt. For a bill from last year, type the year too, like 25-26/5.')).toBeVisible();
  await found(page, r1.number);
  await expect(page.getByTestId('retail-return-bill')).toContainText('total ₹302.00');
  await expect(page.locator('thead th')).toHaveText(['Product', 'Sold', 'Already back', 'Came back now']);
  for (const [position, name, sold] of [[1, 'Salt 1 kg', '4'], [2, 'Butter 100 g', '2'], [3, 'Biscuits 250 g', '3']] as const) {
    const cells = lineRow(page, position).locator('td');
    await expect(cells.nth(0)).toContainText(name);
    await expect(cells.nth(1)).toHaveText(sold);
    await expect(cells.nth(2)).toHaveText('0');
    await expect(qtyBox(page, name)).toHaveValue('');
  }
  await expect(page.getByText('Money back by')).toBeVisible();
  await expect(radio(page, 'Cash')).toBeVisible();
  await expect(radio(page, 'UPI')).toHaveCount(0);
  await expect(radio(page, 'Off the khata')).toHaveCount(0);
  await expect(about(page)).toHaveText('About ₹0.00 back');
  await expect(page.getByRole('button', { name: 'Save return' })).toBeVisible();
});

test('GRET-03 bill number checks (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const r1 = await bill(shop, 'R1');
  await openReturns(page, shop.email);
  for (const typed of ['abc', '', '12a', '1234567890', '25-27/1', 'ABCD/26-27/1']) {
    await find(page, typed);
    await expect(page.getByText('Type the bill number as on the receipt, like 5 or 26-27/5.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save return' })).toHaveCount(0);
  }
  await find(page, '99999');
  await expect(page.getByText('No paid grocery bill has this number at this shop.')).toBeVisible();
  await expect(page.locator('table')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save return' })).toHaveCount(0);

  // GAP02b: the whole printed number finds the bill; the same count with last year's year finds nothing.
  expect(r1.billNo).toMatch(/^INV\/\d{2}-\d{2}\/\d+$/);
  await find(page, r1.billNo ?? '');
  await expect(page.getByTestId('retail-return-bill')).toContainText(`Bill ${r1.billNo},`);
  const year = r1.year ?? 0;
  await find(page, `${String((year - 1) % 100).padStart(2, '0')}-${String(year % 100).padStart(2, '0')}/${r1.number}`);
  await expect(page.getByText('No paid grocery bill has this number at this shop.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save return' })).toHaveCount(0);
});

test('GRET-04 take part of a cash bill back; stock comes back in', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const { salt, biscuits } = shop.p;
  const r1 = await bill(shop, 'R1');
  const [s, b] = [await stockOf(shop.api, salt), await stockOf(shop.api, biscuits)];
  await openReturns(page, shop.email);
  await found(page, r1.number);
  await fillReturn(page, { 'Salt 1 kg': '1', 'Biscuits 250 g': '2' }, ' Damaged pack ');
  await expect(about(page)).toHaveText('About ₹85.00 back');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r1.number}: give ₹85.00 back in cash.`)).toBeVisible();
  const cells = listRows(page).first().locator('td');
  await expect(cells.nth(1)).toHaveText(`Bill ${r1.number} (2 lines)`);
  await expect(cells.nth(2)).toHaveText('Damaged pack');
  await expect(cells.nth(3)).toHaveText('Cash');
  await expect(cells.nth(4)).toHaveText('₹85.00');
  expect(await stockOf(shop.api, salt)).toBe(s + 1);
  expect(await stockOf(shop.api, biscuits)).toBe(b + 2);
  // Step 4: Grocery stock > Moves of Salt 1 kg shows the return.
  await page.goto('/retail/stock');
  await page.getByRole('button', { name: 'Moves of Salt 1 kg' }).click();
  const move = page.getByRole('dialog').locator('tbody tr').first();
  await expect(move).toContainText('Return');
  await expect(move).toContainText('+1');
  await expect(move).toContainText(`Bill ${r1.number}: Damaged pack`);
});

test('GRET-05 Already back, and All back when a line is done', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const r1 = await bill(shop, 'R1');
  await giveBack(shop.api, r1.number, [[1, 1], [3, 2]]); // GRET-04 done
  await openReturns(page, shop.email);
  await found(page, r1.number);
  for (const [position, back] of [[1, '1'], [2, '0'], [3, '2']] as const) await expect(lineRow(page, position).locator('td').nth(2)).toHaveText(back);
  await fillReturn(page, { 'Biscuits 250 g': '1' }, 'Wrong item');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r1.number}: give ₹30.00 back in cash.`)).toBeVisible();
  await found(page, r1.number);
  await expect(lineRow(page, 3).locator('td').nth(2)).toHaveText('3');
  await expect(lineRow(page, 3)).toContainText('All back');
  await expect(qtyBox(page, 'Biscuits 250 g')).toHaveCount(0);
  await expect(qtyBox(page, 'Salt 1 kg')).toBeVisible();
  await expect(qtyBox(page, 'Butter 100 g')).toBeVisible();
});

test('GRET-06 nothing comes back twice, also from two tabs (neg)', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const { salt } = shop.p;
  const r1 = await bill(shop, 'R1');
  await giveBack(shop.api, r1.number, [[1, 1], [3, 2]]); // GRET-04 done: 3 salts left
  const before = await stockOf(shop.api, salt);
  await openReturns(page, shop.email);
  await found(page, r1.number);
  await fillReturn(page, { 'Salt 1 kg': '4' }, 'Damaged');
  await expectRefusedOnScreen(page, 'Salt 1 kg: only 3 can still come back.');
  expect(await returnsOf(shop.api)).toHaveLength(1);

  // Step 2: tab B was opened before tab A saved and is not refreshed.
  const tabB = await page.context().newPage();
  await tabB.goto('/retail/returns');
  await found(tabB, r1.number);
  await found(page, r1.number);
  await fillReturn(page, { 'Salt 1 kg': '3' }, 'Damaged');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r1.number}: give ₹75.00 back in cash.`)).toBeVisible();
  await fillReturn(tabB, { 'Salt 1 kg': '1' }, 'Damaged');
  await expectRefusedOnScreen(tabB, 'Line 1: only 0 of Salt 1 kg can still be returned.');
  expect(await stockOf(shop.api, salt)).toBe(before + 3);
  expect(await returnsOf(shop.api)).toHaveLength(2);
});

test('GRET-07 GRET-08 quantity and reason checks on a pack line (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const { butter, rice } = shop.p;
  const r4 = await bill(shop, 'R4');
  const stock = [await stockOf(shop.api, butter), await stockOf(shop.api, rice)];
  await openReturns(page, shop.email);
  await found(page, r4.number);
  for (const [qty, text] of [
    ['1.5', 'Butter 100 g: Pieces and packs are counted in whole numbers.'],
    ['abc', 'Butter 100 g: Use numbers only, like 12 or 1.5.'],
    ['-1', 'Butter 100 g: Use numbers only, like 12 or 1.5.'],
    ['100001', 'Butter 100 g: The quantity must be 0 or more, up to 1,00,000.'],
  ]) {
    await fillReturn(page, { 'Butter 100 g': qty }, 'Damaged');
    await expectRefusedOnScreen(page, text);
  }
  await fillReturn(page, { 'Butter 100 g': '', 'Rice 5 kg': '' }, 'Damaged');
  await expectRefusedOnScreen(page, 'Type what came back on at least one line.');
  await fillReturn(page, { 'Butter 100 g': '0', 'Rice 5 kg': '0' }, 'Damaged');
  await expectRefusedOnScreen(page, 'Type what came back on at least one line.');
  // GRET-08: the reason.
  await fillReturn(page, { 'Butter 100 g': '1', 'Rice 5 kg': '' }, '');
  await expectRefusedOnScreen(page, 'Say why the goods came back.');
  await fillReturn(page, {}, '   ');
  await expectRefusedOnScreen(page, 'Say why the goods came back.');
  const reason = page.getByLabel('Reason');
  await expect(reason).toHaveAttribute('placeholder', 'For example damaged or wrong item');
  await reason.fill('');
  await reason.pressSequentially('a'.repeat(90));
  await expect(reason).toHaveValue('a'.repeat(80));
  expect(await returnsOf(shop.api)).toHaveLength(0);
  expect([await stockOf(shop.api, butter), await stockOf(shop.api, rice)]).toEqual(stock);
});

test('GRET-09 money back is the price paid after the bill discount, GST included', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret', { discounts: true });
  const r2 = await bill(shop, 'R2');
  await openReturns(page, shop.email);
  await found(page, r2.number);
  await expect(page.getByTestId('retail-return-bill')).toContainText('total ₹198.00');
  await fillReturn(page, { 'Biscuits 250 g': '1' }, 'Stale');
  await expect(about(page)).toHaveText('About ₹27.00 back');
  await expect(page.locator('main').getByText(/GST/)).toHaveCount(0);
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r2.number}: give ₹27.00 back in cash.`)).toBeVisible();
  await found(page, r2.number);
  await fillReturn(page, { 'Detergent 1 kg': '1' }, 'Leaking');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r2.number}: give ₹117.00 back in cash.`)).toBeVisible();
});

test('GRET-10 loose goods, and the last of a line gives back exactly what is left', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const { sugar } = shop.p;
  const r3 = await bill(shop, 'R3');
  const before = await stockOf(shop.api, sugar);
  await openReturns(page, shop.email);
  await found(page, r3.number);
  await expect(lineRow(page, 1).locator('td').nth(1)).toHaveText('2.500');
  for (let i = 0; i < 2; i++) {
    if (i > 0) await found(page, r3.number);
    await fillReturn(page, { 'Sugar loose': '1.111' }, 'Insects');
    await expect(about(page)).toHaveText('About ₹48.88 back');
    await saveReturn(page);
    await expect(page.getByText(`Bill ${r3.number}: give ₹48.88 back in cash.`).first()).toBeVisible();
    await expect.poll(async () => (await returnsOf(shop.api)).length).toBe(i + 1);
  }
  await found(page, r3.number);
  await fillReturn(page, { 'Sugar loose': '0.278' }, 'Insects');
  await expect(about(page)).toHaveText('About ₹12.23 back');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r3.number}: give ₹12.24 back in cash.`)).toBeVisible();
  const total = (await returnsOf(shop.api)).reduce((sum, r) => sum + r.amount, 0);
  expect(Math.round(total * 100) / 100).toBe(110);
  expect(await stockOf(shop.api, sugar)).toBeCloseTo(before + 2.5, 3);
  await found(page, r3.number);
  await expect(lineRow(page, 1)).toContainText('All back');
});

test('GRET-11 loose quantity checks (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const r3 = await bill(shop, 'R3');
  await openReturns(page, shop.email);
  await found(page, r3.number);
  await fillReturn(page, { 'Sugar loose': '1.2345' }, 'Insects');
  await expectRefusedOnScreen(page, 'Sugar loose: Use at most 3 decimals for kg and litre.');
  await fillReturn(page, { 'Sugar loose': '3' }, 'Insects');
  await expectRefusedOnScreen(page, 'Sugar loose: only 2.500 can still come back.');
  expect(await returnsOf(shop.api)).toHaveLength(0);
});
