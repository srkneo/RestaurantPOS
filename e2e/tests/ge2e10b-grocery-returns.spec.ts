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

test('GRET-12 money back by UPI, up to what was paid by UPI', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const r4 = await bill(shop, 'R4');
  await openReturns(page, shop.email);
  await found(page, r4.number);
  await expect(radio(page, 'Cash')).toBeVisible();
  await expect(radio(page, 'UPI')).toBeVisible();
  await expect(page.getByText('Up to ₹200.00 can go back by UPI.')).toBeVisible();
  await fillReturn(page, { 'Butter 100 g': '1' }, 'Wrong item', 'UPI');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r4.number}: send ₹56.00 back by UPI.`)).toBeVisible();
  await expect(listRows(page).first().locator('td').nth(3)).toHaveText('UPI');
  await expect(listRows(page).first().locator('td').nth(4)).toHaveText('₹56.00');
  await found(page, r4.number);
  await expect(page.getByText('Up to ₹144.00 can go back by UPI.')).toBeVisible();
});

test('GRET-13 a UPI refund above the UPI left is refused (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const { rice } = shop.p;
  const r4 = await bill(shop, 'R4');
  await giveBack(shop.api, r4.number, [[2, 1]], 'upi'); // GRET-12 done
  const before = await stockOf(shop.api, rice);
  await openReturns(page, shop.email);
  await found(page, r4.number);
  await fillReturn(page, { 'Rice 5 kg': '1' }, 'Wrong item', 'UPI');
  await expectRefusedOnScreen(page, 'Only ₹144.00 of this bill was paid by UPI and not yet given back. Give the rest in cash.');
  expect(await stockOf(shop.api, rice)).toBe(before);
  await radio(page, 'Cash').check();
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r4.number}: give ₹420.00 back in cash.`)).toBeVisible();
  expect(await stockOf(shop.api, rice)).toBe(before + 1);
});

test('GRET-14 the UPI choice goes when the UPI is all given back', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const r5 = await bill(shop, 'R5');
  await openReturns(page, shop.email);
  await found(page, r5.number);
  await fillReturn(page, { 'Biscuits 250 g': '1' }, 'Damaged', 'UPI');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r5.number}: send ₹30.00 back by UPI.`)).toBeVisible();
  await found(page, r5.number);
  await expect(radio(page, 'Cash')).toBeVisible();
  await expect(radio(page, 'UPI')).toHaveCount(0);
  await expect(page.getByText(/can go back by UPI/)).toHaveCount(0);
  await fillReturn(page, { 'Salt 1 kg': '2' }, 'Damaged');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r5.number}: give ₹50.00 back in cash.`)).toBeVisible();
  await found(page, r5.number);
  await expect(lineRow(page, 1)).toContainText('All back');
  await expect(lineRow(page, 2)).toContainText('All back');
});

test('GRET-15 money back off the khata', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret', { customers: true });
  const r6 = await bill(shop, 'R6');
  await openReturns(page, shop.email);
  await found(page, r6.number);
  await expect(radio(page, 'Cash')).toBeVisible();
  await expect(radio(page, 'Off the khata')).toBeVisible();
  await expect(radio(page, 'UPI')).toHaveCount(0);
  await expect(page.getByText('Up to ₹200.00 can come off the khata.')).toBeVisible();
  await fillReturn(page, { 'Detergent 1 kg': '1' }, 'Leaking', 'Off the khata');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r6.number}: ₹130.00 taken off the khata.`)).toBeVisible();
  await expect(listRows(page).first().locator('td').nth(3)).toHaveText('Off the khata');
  await expect(listRows(page).first().locator('td').nth(4)).toHaveText('₹130.00');
  // Step 3: Grocery billing > Khata, open Ramesh Patel.
  await page.goto('/retail/khata');
  await page.getByRole('button', { name: 'Open the khata of Ramesh Patel' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Owes ₹70.00.');
  const top = dialog.locator('tbody tr').first();
  await expect(top).toContainText(`Return on bill ${r6.number}`);
  await expect(top).toContainText(/[-−]₹130\.00/);
});

test('GRET-16 off the khata more than allowed is refused (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret', { customers: true });
  const ramesh = shop.c.ramesh;
  const r6 = await bill(shop, 'R6');
  await giveBack(shop.api, r6.number, [[1, 1]], 'khata'); // GRET-15 done: ₹70 of R6 still on khata
  await openReturns(page, shop.email);
  await found(page, r6.number);
  await expect(page.getByText('Up to ₹70.00 can come off the khata.')).toBeVisible();
  await fillReturn(page, { 'Detergent 1 kg': '1' }, 'Leaking', 'Off the khata');
  await expectRefusedOnScreen(page, 'Only ₹70.00 of this bill is on khata and not yet taken off. Give the rest in cash.');
  await ok(await shop.api.post(`/api/retail/khata/customers/${ramesh.id}/payments`, { data: { amount: 50, mode: 'cash' } }));
  await found(page, r6.number);
  await fillReturn(page, { 'Biscuits 250 g': '1' }, 'Stale', 'Off the khata');
  await expectRefusedOnScreen(page, 'The customer owes only ₹20.00 on khata now. Give the rest in cash.');
  expect(await returnsOf(shop.api)).toHaveLength(1);
  await radio(page, 'Cash').check();
  await saveReturn(page);
  await expect(page.getByText(`Bill ${r6.number}: give ₹30.00 back in cash.`)).toBeVisible();
  const detail = await ok(await shop.api.get(`/api/retail/khata/customers/${ramesh.id}`));
  expect(detail.customer.balance).toBe(20);
});

test('GRET-17 wrong refund or lines sent straight to the server (API, neg)', async () => {
  const shop = await groceryShop('GE2E Ret');
  const { salt } = shop.p;
  const r1 = await bill(shop, 'R1');
  const before = await stockOf(shop.api, salt);
  const good = { lines: [{ position: 1, quantity: 1 }], refund: 'cash', reason: 'Damaged' };
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ refund: 'card' }, 'Choose how the money goes back: cash, UPI or khata.'],
    [{ refund: 'upi' }, 'This bill was not paid by UPI, so give the money back in cash.'],
    [{ refund: 'khata' }, 'This bill was not on khata, so give the money back in cash.'],
    [{ lines: [{ position: 9, quantity: 1 }] }, 'Line 9: this line is not on the bill.'],
    [{ lines: [{ position: 1, quantity: 1 }, { position: 1, quantity: 1 }] }, 'Line 1: this line is listed twice.'],
    [{ lines: [{ position: 1 }] }, 'Line 1: type the quantity that came back.'],
    [{ reason: ' ' }, 'Say why the goods came back, for example damaged or wrong item.'],
    [{ reason: 'a'.repeat(81) }, 'Keep the reason to 80 letters.'],
    [{ lines: [] }, 'Pick at least one product to return.'],
  ];
  for (const [change, message] of cases) {
    const res = await shop.api.post(`/api/retail/returns/bill/${r1.number}`, { data: { ...good, ...change } });
    await expectRefused(res, 400, message);
  }
  expect(await returnsOf(shop.api)).toHaveLength(0);
  expect(await stockOf(shop.api, salt)).toBe(before);
});

test('GRET-18 Back to returns saves nothing', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const r4 = await bill(shop, 'R4');
  const before = await stockOf(shop.api, shop.p.butter);
  await openReturns(page, shop.email);
  await found(page, r4.number);
  await qtyBox(page, 'Butter 100 g').fill('1');
  await page.getByLabel('Reason').fill('Damaged');
  await page.getByRole('button', { name: 'Back to returns' }).click();
  await expect(page.getByText('No returns yet.')).toBeVisible();
  expect(await returnsOf(shop.api)).toHaveLength(0);
  expect(await stockOf(shop.api, shop.p.butter)).toBe(before);
});

test('GRET-19 a manager can take a return', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const sale = await sell(shop.api, [[shop.p.butter, 1]]);
  const manager = await staffOf(shop, 'manager');
  await signIn(page, manager.email, manager.password);
  await mainNav(page).getByRole('button', { name: 'Products & stock', exact: true }).click();
  await mainNav(page).getByRole('link', { name: 'Returns', exact: true }).click();
  await found(page, sale.number);
  await fillReturn(page, { 'Butter 100 g': '1' }, 'Damaged');
  await saveReturn(page);
  await expect(page.getByText(`Bill ${sale.number}: give ₹56.00 back in cash.`)).toBeVisible();
  await expect(listRows(page)).toHaveCount(1);
  await expect(listRows(page).first().locator('td').nth(1)).toContainText(`Bill ${sale.number}`);
});

test('GRET-20 a cashier cannot take returns (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Ret');
  const r1 = await bill(shop, 'R1');
  const cashier = await staffOf(shop, 'cashier');
  await signIn(page, cashier.email, cashier.password);
  await expect(mainNav(page)).toBeVisible();
  const group = mainNav(page).getByRole('button', { name: 'Products & stock', exact: true });
  if (await group.count()) await group.click();
  await expect(mainNav(page).getByRole('link', { name: 'Returns', exact: true })).toHaveCount(0);
  await page.goto('/retail/returns');
  await expect(page.getByText('You do not have access to this page.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take a return' })).toHaveCount(0);
  const api = await apiAs(cashier.email, cashier.password);
  expect((await api.get('/api/retail/returns')).status()).toBe(403);
  const refused = await giveBackRes(api, r1.number, [[1, 1]]);
  expect(refused.status()).toBe(403);
  // GAP03b (Mahesh, 15 Dec 2026): the 403 says why.
  expect((await refused.json()).message).toBe('Only the owner or manager can take returns.');
  await api.dispose();
  expect(await returnsOf(shop.api)).toHaveLength(0);
});

test('GRET-21 another business: bills and returns stay apart (neg)', async ({ page, browser }) => {
  const kirana = await groceryShop('GE2E Ret');
  const other = await groceryShop('GE2E Ret Other');
  const mine = await sell(kirana.api, [[kirana.p.salt, 1]]); // ₹25.00
  await sell(other.api, [[other.p.rice, 1]]);
  const onlyThere = await sell(other.api, [[other.p.rice, 2]]); // a number Test Kirana has not reached
  await openReturns(page, kirana.email);
  await find(page, onlyThere.number);
  await expect(page.getByText('No paid grocery bill has this number at this shop.')).toBeVisible();
  // When both shops have the number, only this shop's bill shows.
  await found(page, mine.number);
  await expect(page.getByTestId('retail-return-bill')).toContainText('total ₹25.00');
  await giveBack(kirana.api, mine.number, [[1, 1]]);
  const otherPage = await (await browser.newContext()).newPage();
  await openReturns(otherPage, other.email);
  await expect(otherPage.getByText('No returns yet.')).toBeVisible();
  expect(await returnsOf(other.api)).toHaveLength(0);
  await otherPage.context().close();
  // Step 3 (a second outlet of Test Kirana) is not run: the app has no way to add an outlet.
});
