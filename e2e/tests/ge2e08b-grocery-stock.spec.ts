import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { OWNER_PASSWORD, ok, signIn } from './support/pos';
import { apiAs, expectRefused, newBusiness } from './support/biz';
import { addPurchase, changeProduct, groceryShop, hold, sell, staffOf, stockOf, type Product, type Shop } from './support/grocery';

// GE2E08 (Mahesh, 15 Dec 2026): grocery test plan section 8 (GSTK-01 to GSTK-23).
// Every test starts from "after GPUR-01" in a fresh grocery business: supplier bill ST/1001 from Shree Traders with
// Salt 50 at 20, Butter 24 at 48, Detergent 10 at 110, Rice 5 at 380, no reorder levels, no sales.
// Sales and setup go through the API; the stock screen (/retail/stock, RTL07c) is checked as the owner or manager.

async function afterGpur01(): Promise<Shop> {
  const shop = await groceryShop('GE2E Stk');
  const line = (p: Product, quantity: number, costPrice: number) => ({ productId: p.id, quantity, costPrice });
  await addPurchase(shop.api, { supplier: 'Shree Traders', billNo: 'ST/1001',
    lines: [line(shop.p.salt, 50, 20), line(shop.p.butter, 24, 48), line(shop.p.detergent, 10, 110), line(shop.p.rice, 5, 380)] });
  return shop;
}
type Person = { email: string; password: string; displayName?: string };
// A cashier of the shop, signed in on the API (sell() pays the whole quoted total in cash).
async function cashierOf(shop: Shop) {
  const staff = await staffOf(shop, 'cashier') as Person;
  return { ...staff, api: await apiAs(staff.email, staff.password) };
}
const sellAsCashier = async (shop: Shop, lines: Array<[Product, number]>) => sell((await cashierOf(shop)).api, lines);
const stockUrl = (p: Product, what: string) => `/api/retail/stock/${p.id}/${what}`;
const count = (api: APIRequestContext, p: Product, counted: number, note?: string) => api.post(stockUrl(p, 'count'), { data: { counted, note } });
const damage = (api: APIRequestContext, p: Product, quantity: number, note: string) => api.post(stockUrl(p, 'damage'), { data: { quantity, note } });
const reorder = (api: APIRequestContext, p: Product, level: number) => api.put(stockUrl(p, 'reorder'), { data: { level } });
const movesApi = async (api: APIRequestContext, p: Product): Promise<unknown[]> => ok(await api.get(stockUrl(p, 'moves')));

async function openStock(page: Page, email: string, password = OWNER_PASSWORD, ready = true) {
  await signIn(page, email, password);
  await page.goto('/retail/stock');
  if (ready) await expect(page.getByRole('heading', { name: 'Grocery stock' })).toBeVisible({ timeout: 10_000 });
}
// A fresh shop after GPUR-01, with optional setup, and its owner on the stock screen.
async function start(page: Page, setup?: (shop: Shop) => Promise<unknown>) {
  const shop = await afterGpur01();
  if (setup) await setup(shop);
  await openStock(page, shop.email);
  return shop;
}
const rowOf = (page: Page, p: Product) => page.getByTestId(`retail-stock-${p.id}`);
const stockCell = (page: Page, p: Product) => rowOf(page, p).locator('td').nth(1);
const value = (page: Page) => page.getByTestId('retail-stock-value');
const bodyRows = (page: Page) => page.locator('main table tbody tr');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toast = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible({ timeout: 5000 });
const cellTexts = (rows: Locator, n = 5) => rows.evaluateAll((trs, k) =>
  trs.map((tr) => [...tr.querySelectorAll('td')].slice(0, k).map((td) => (td as HTMLElement).innerText.trim())), n);
const tableRows = (page: Page) => cellTexts(bodyRows(page), 4);

// One row: In stock (and the red Low badge), Reorder at, Value at cost.
async function expectRow(page: Page, p: Product, onHand: string, opts: { low?: boolean; reorder?: string; value?: string } = {}) {
  const cells = rowOf(page, p).locator('td');
  const low = cells.nth(1).getByText('Low', { exact: true });
  await expect(cells.nth(1)).toHaveText(new RegExp(`^${esc(onHand)}\\s*${opts.low ? 'Low' : ''}$`));
  await expect(low).toHaveCount(opts.low ? 1 : 0);
  if (opts.low) await expect(low).toHaveClass(/danger/);
  if (opts.reorder !== undefined) await expect(cells.nth(2)).toHaveText(opts.reorder);
  if (opts.value !== undefined) await expect(cells.nth(3)).toHaveText(opts.value);
}

// The row buttons open "Count X", "Damage of X", "Reorder level of X" and "Moves of X" (each dialog has that title).
type Mode = 'Count' | 'Damage of' | 'Reorder level of' | 'Moves of';
async function openDialog(page: Page, mode: Mode, p: Product) {
  await rowOf(page, p).getByRole('button', { name: `${mode} ${p.name}` }).click();
  const dialog = page.getByRole('dialog', { name: `${mode} ${p.name}` });
  await expect(dialog).toBeVisible();
  return dialog;
}
const qtyBox = (dialog: Locator) => dialog.getByLabel(/^(Counted on the shelf|Damaged quantity|Reorder level) \(/);
async function save(dialog: Locator, qty: string, note?: string) {
  await qtyBox(dialog).fill(qty);
  if (note !== undefined) await dialog.getByLabel(/^(Note|Reason)$/).fill(note);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
}
async function act(page: Page, mode: Mode, p: Product, qty: string, note?: string, toastText?: string) {
  const dialog = await openDialog(page, mode, p);
  await save(dialog, qty, note);
  await expect(dialog).toBeHidden();
  if (toastText) await toast(page, toastText);
}
// Each wrong value is refused in the dialog's alert and the dialog stays open.
async function refuses(dialog: Locator, cases: Array<[string, string, string?]>) {
  for (const [qty, message, note] of cases) {
    await save(dialog, qty, note);
    await expect(dialog.getByRole('alert')).toHaveText(message);
    await expect(dialog).toBeVisible();
  }
}
const search = async (page: Page, text: string) => {
  await page.getByLabel('Name, barcode or short code').fill(text);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
};
// The Moves dialog rows [When, What, Change, Note, By], newest first; wcn keeps What, Change, Note.
async function moves(dialog: Locator) {
  await expect(dialog.locator('tbody tr').first()).toBeVisible();
  return cellTexts(dialog.locator('tbody tr'));
}
const movesOf = async (page: Page, p: Product) => moves(await openDialog(page, 'Moves of', p));
const wcn = (rows: string[][]) => rows.map((r) => r.slice(1, 4));
const firstChange = (dialog: Locator) => dialog.locator('tbody tr').first().locator('td').nth(2);
const done = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
// "By" names the person: their display name or email.
const byPerson = (who: { email: string; displayName?: string }) => new RegExp(`^(${esc(who.email)}${who.displayName ? `|${esc(who.displayName)}` : ''})$`);

const BASE_ROWS = [
  ['Biscuits 250 g', '0 Pack', 'Not set', '₹0.00'], ['Butter 100 g', '24 Piece', 'Not set', '₹1152.00'],
  ['Detergent 1 kg', '10 Pack', 'Not set', '₹1100.00'], ['Rice 5 kg', '5 Pack', 'Not set', '₹1900.00'],
  ['Salt 1 kg', '50 Pack', 'Not set', '₹1000.00'], ['Sugar loose', '0.000 Kg', 'Not set', '₹0.00'],
];
const [NUMBERS, WHOLE, DECIMALS] = ['Use numbers only, like 12 or 1.5.', 'Pieces and packs are counted in whole numbers.', 'Use at most 3 decimals for kg and litre.'];
const [RANGE0, RANGE] = ['The quantity must be 0 or more, up to 1,00,000.', 'The quantity must be more than 0, up to 1,00,000.'];
const REASON = 'Say why, for example expired or broken pack.';
const SALT_MOVES = [['Sale', '-3', ''], ['Supplier bill', '+50', '']];

test('GSTK-13 set a reorder level and see low stock', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await start(page, (s) => sellAsCashier(s, [[s.p.salt, 3], [s.p.rice, 2]])); // Butter 24, Rice 3
  const dialog = await openDialog(page, 'Reorder level of', shop.p.butter);
  await expect(dialog.getByLabel('Reorder level (Piece)')).toBeVisible();
  await expect(dialog.getByText('The product shows as low at or below this. Leave it empty for no alert.')).toBeVisible();
  await save(dialog, '10');
  await toast(page, 'Butter 100 g: reorder level saved.');
  await expectRow(page, shop.p.butter, '24 Piece', { reorder: '10', low: false });
  await act(page, 'Reorder level of', shop.p.rice, '3', undefined, 'Rice 5 kg: reorder level saved.');
  await expectRow(page, shop.p.rice, '3 Pack', { reorder: '3', low: true }); // at the level counts as low
  await page.getByLabel('Only low stock').check();
  await expect(bodyRows(page)).toHaveCount(1);
  await expect(rowOf(page, shop.p.rice)).toBeVisible();
  await expect(value(page)).toHaveText('Stock value at cost: ₹1140.00');
  await page.getByLabel('Only low stock').uncheck();
  await expect(bodyRows(page)).toHaveCount(6);
});

test('GSTK-14 Low at the boundary, and clearing the level', async ({ page }) => {
  const shop = await start(page, async (s) => {
    await sellAsCashier(s, [[s.p.salt, 3], [s.p.rice, 2]]);
    await ok(await reorder(s.api, s.p.butter, 10));
    await ok(await reorder(s.api, s.p.rice, 3));
    await sellAsCashier(s, [[s.p.butter, 14]]);
  });
  await expectRow(page, shop.p.butter, '10 Piece', { low: true });
  await act(page, 'Count', shop.p.butter, '11');
  await expectRow(page, shop.p.butter, '11 Piece', { low: false });
  const dialog = await openDialog(page, 'Reorder level of', shop.p.rice);
  await expect(qtyBox(dialog)).toHaveValue('3');
  await save(dialog, '');
  await toast(page, 'Rice 5 kg: reorder level saved.');
  await expectRow(page, shop.p.rice, '3 Pack', { reorder: 'Not set', low: false });
});

test('GSTK-15 checks on reorder level (neg)', async ({ page }) => {
  const shop = await start(page);
  let dialog = await openDialog(page, 'Reorder level of', shop.p.salt);
  await refuses(dialog, [['2.5', WHOLE], ['abc', NUMBERS], ['100001', RANGE0], ['-3', NUMBERS]]);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expectRow(page, shop.p.salt, '50 Pack', { reorder: 'Not set' });
  dialog = await openDialog(page, 'Reorder level of', shop.p.sugar);
  await refuses(dialog, [['0.7505', DECIMALS]]);
  // Accepted: 10.5 on Sugar loose, so Sugar at 0 Kg is now low; 0 on Salt (low only when stock is 0 or below).
  await save(dialog, '10.5');
  await expectRow(page, shop.p.sugar, '0.000 Kg', { reorder: '10.500', low: true });
  await act(page, 'Reorder level of', shop.p.salt, '0');
  await expectRow(page, shop.p.salt, '50 Pack', { reorder: '0', low: false });
});

test('GSTK-16 nothing low on stock', async ({ page }) => {
  await start(page, async (s) => ok(await reorder(s.api, s.p.butter, 10))); // 24 > 10
  await page.getByLabel('Only low stock').check();
  await expect(page.getByText('Nothing is low on stock right now.')).toBeVisible();
  await expect(page.locator('main table')).toHaveCount(0);
});

test('GSTK-17 Moves dialog: columns, kinds, Done, empty and only the latest 100', async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await start(page, async (s) => {
    await sellAsCashier(s, [[s.p.salt, 3]]);
    await ok(await count(s.api, s.p.salt, 45, 'Shelf count'));
    await ok(await damage(s.api, s.p.detergent, 2, 'Broken pack'));
    for (let i = 1; i <= 101; i++) await ok(await count(s.api, s.p.butter, i)); // 102 moves on Butter
  });
  const dialog = await openDialog(page, 'Moves of', shop.p.salt);
  await expect(dialog.locator('thead th')).toHaveText(['When', 'What', 'Change', 'Note', 'By']);
  const rows = await moves(dialog);
  expect(wcn(rows)).toEqual([['Stock count', '-2', 'Shelf count'], ...SALT_MOVES]);
  for (const r of rows) expect(r[0]).toMatch(/\d{1,2}\/\d{1,2}\/\d{2,4},? \d{1,2}:\d{2}/); // date and time
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  expect(wcn(await movesOf(page, shop.p.detergent))[0]).toEqual(['Damage', '-2', 'Broken pack']);
  await done(page);
  await expect((await openDialog(page, 'Moves of', shop.p.sugar)).getByText('No stock moves yet.')).toBeVisible();
  await done(page);
  await expect((await openDialog(page, 'Moves of', shop.p.butter)).locator('tbody tr')).toHaveCount(100);
});

test('GSTK-18 stock value uses the latest cost price', async ({ page }) => {
  const shop = await start(page, async (s) => {
    await sellAsCashier(s, [[s.p.salt, 3]]);
    await ok(await count(s.api, s.p.salt, 45));
  });
  await expectRow(page, shop.p.salt, '45 Pack', { value: '₹900.00' });
  await expect(value(page)).toHaveText('Stock value at cost: ₹5052.00');
  await addPurchase(shop.api, { supplier: 'Shree Traders', billNo: 'ST/1002', lines: [{ productId: shop.p.salt.id, quantity: 10, costPrice: 22 }] });
  await page.reload();
  await expectRow(page, shop.p.salt, '55 Pack', { value: '₹1210.00' }); // all 55 at the new cost, not an average
  await expect(value(page)).toHaveText('Stock value at cost: ₹5362.00'); // up by ₹310.00
});

test('GSTK-19 a manager can do all stock work', async ({ page }) => {
  const shop = await afterGpur01();
  const manager = await staffOf(shop, 'manager') as Person;
  await openStock(page, manager.email, manager.password);
  expect(await tableRows(page)).toEqual(BASE_ROWS);
  await expect(value(page)).toHaveText('Stock value at cost: ₹5152.00');
  await act(page, 'Count', shop.p.detergent, '9', undefined, 'Detergent 1 kg: stock is now 9 Pack.');
  await act(page, 'Damage of', shop.p.detergent, '1', 'Leaking', 'Detergent 1 kg: 1 Pack taken out as damaged.');
  await act(page, 'Reorder level of', shop.p.detergent, '5', undefined, 'Detergent 1 kg: reorder level saved.');
  await expectRow(page, shop.p.detergent, '8 Pack', { reorder: '5' });
  const rows = await movesOf(page, shop.p.detergent);
  expect(wcn(rows).slice(0, 2)).toEqual([['Damage', '-1', 'Leaking'], ['Stock count', '-1', '']]);
  for (const r of rows.slice(0, 2)) expect(r[4]).toMatch(byPerson(manager));
});

test('GSTK-20 a cashier cannot see or change stock (neg)', async ({ page }) => {
  const shop = await afterGpur01();
  const cashier = await cashierOf(shop);
  await signIn(page, cashier.email, cashier.password);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const group = nav.getByRole('button', { name: 'Products & stock' });
  if (await group.count()) await group.click();
  await expect(nav.getByRole('link', { name: 'Grocery stock' })).toHaveCount(0);
  await page.goto('/retail/stock');
  await expect(page.locator('main table')).toHaveCount(0);
  await expect(value(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Count|Damage of|Reorder level of) / })).toHaveCount(0);
  // The server refuses the cashier's stock reads, counts, damage and reorder level (API, neg).
  expect((await cashier.api.get('/api/retail/stock')).status()).toBe(403);
  expect((await cashier.api.get(stockUrl(shop.p.salt, 'moves'))).status()).toBe(403);
  expect((await count(cashier.api, shop.p.salt, 1)).status()).toBe(403);
  expect((await damage(cashier.api, shop.p.salt, 1, 'Broken')).status()).toBe(403);
  expect((await reorder(cashier.api, shop.p.salt, 5)).status()).toBe(403);
  expect(await stockOf(shop.api, shop.p.salt)).toBe(50);
});

test('GSTK-21 another business sees none of this stock (neg)', async ({ page }) => {
  const kirana = await afterGpur01();
  const other = await groceryShop('GE2E Stk Other', { products: [] });
  await openStock(page, other.email);
  await expect(page.getByText('No grocery products found.')).toBeVisible();
  await search(page, '8901000000019');
  await expect(page.getByText('No grocery products found.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Salt 1 kg');
  // API: Other Kirana cannot read or count Test Kirana's product.
  expect(await ok(await other.api.get('/api/retail/stock?q=8901000000019'))).toEqual([]);
  expect((await other.api.get(stockUrl(kirana.p.salt, 'moves'))).status()).toBe(404);
  expect((await count(other.api, kirana.p.salt, 1)).status()).toBe(404);
  expect(await stockOf(kirana.api, kirana.p.salt)).toBe(50);
});

test('GSTK-22 stock is per outlet', async () => {
  test.skip(true, 'Needs a second outlet; the app has no way to add an outlet.');
});

test('GSTK-23 grocery billing not switched on (neg)', async ({ page }) => {
  const restaurant = await newBusiness('GE2E Stk Rest');
  await openStock(page, restaurant.email, OWNER_PASSWORD, false);
  await expect(page.getByRole('alert')).toContainText('Grocery billing is not switched on for this shop.');
  await expect(page.locator('main table')).toHaveCount(0);
  await expect(value(page)).toHaveCount(0);
  expect((await restaurant.api.get('/api/retail/stock')).status()).toBe(403);
});
