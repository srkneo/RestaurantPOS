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

test('GSTK-01 stock list after the first supplier bill', async ({ page }) => {
  const shop = await afterGpur01();
  await signIn(page, shop.email, OWNER_PASSWORD);
  const nav = page.getByRole('navigation', { name: 'Main' }); // Products & stock ▾ → Grocery stock
  await nav.getByRole('button', { name: 'Products & stock' }).click();
  await nav.getByRole('link', { name: 'Grocery stock' }).click();
  await expect(page).toHaveURL(/\/retail\/stock$/);
  await expect(page.getByRole('heading', { name: 'Grocery stock' })).toBeVisible();
  await expect(page.getByText('Paid bills take stock out and supplier bills bring it in. Count the shelf here, or take damaged goods out.')).toBeVisible();
  await expect(page.locator('main table thead th')).toHaveText(['Product', 'In stock', 'Reorder at', 'Value at cost', '']);
  await expect(bodyRows(page)).toHaveCount(6);
  expect(await tableRows(page)).toEqual(BASE_ROWS); // sorted by name, "Not set" everywhere
  await expect(page.locator('main').getByText('Low', { exact: true })).toHaveCount(0);
  for (const p of Object.values(shop.p)) {
    for (const mode of ['Count', 'Damage of', 'Reorder level of', 'Moves of']) await expect(rowOf(page, p).getByRole('button', { name: `${mode} ${p.name}` })).toBeVisible();
  }
  await expect(value(page)).toHaveText('Stock value at cost: ₹5152.00');
});

test('GSTK-02 search the stock list', async ({ page }) => {
  const shop = await start(page);
  const names = async () => (await tableRows(page)).map((r) => r[0]);
  await search(page, ' salt ');
  await expect(bodyRows(page)).toHaveCount(1);
  expect(await names()).toEqual(['Salt 1 kg']);
  await expect(value(page)).toHaveText('Stock value at cost: ₹1000.00'); // only the rows shown
  await search(page, '8901000000064');
  await expect.poll(names).toEqual(['Rice 5 kg']);
  await search(page, 'DET1');
  await expect.poll(names).toEqual(['Detergent 1 kg']);
  await search(page, 'xyz');
  await expect(page.getByText('No grocery products found.')).toBeVisible();
  await expect(page.locator('main table')).toHaveCount(0);
  await search(page, '');
  await expect(bodyRows(page)).toHaveCount(6);
  await expect(value(page)).toHaveText('Stock value at cost: ₹5152.00');
  // 6. A switched-off product is not listed.
  await ok(await changeProduct(shop.api, shop.p.biscuits, { isActive: false }));
  await page.reload();
  await search(page, 'Biscuits');
  await expect(page.getByText('No grocery products found.')).toBeVisible();
  await expect(rowOf(page, shop.p.biscuits)).toHaveCount(0);
});

test('GSTK-03 a paid bill takes stock out', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await afterGpur01();
  const cashier = await cashierOf(shop);
  await sell(cashier.api, [[shop.p.salt, 3], [shop.p.rice, 2]]);
  await openStock(page, shop.email);
  await expectRow(page, shop.p.salt, '47 Pack', { value: '₹940.00' });
  await expectRow(page, shop.p.rice, '3 Pack', { value: '₹1140.00' });
  await expectRow(page, shop.p.butter, '24 Piece', { value: '₹1152.00' });
  await expectRow(page, shop.p.detergent, '10 Pack', { value: '₹1100.00' });
  await expect(value(page)).toHaveText('Stock value at cost: ₹4332.00');
  const dialog = await openDialog(page, 'Moves of', shop.p.salt);
  const rows = await moves(dialog);
  expect(wcn(rows)).toEqual(SALT_MOVES);
  await expect(firstChange(dialog)).toHaveClass(/text-danger/);
  expect(rows[0][4]).toMatch(byPerson(cashier));
});

test('GSTK-04 a held bill does not change stock until it is paid', async ({ page }) => {
  const shop = await afterGpur01();
  const cashier = await cashierOf(shop);
  await sell(cashier.api, [[shop.p.salt, 3]]);
  const held = await hold(cashier.api, [[shop.p.salt, 5]]);
  await openStock(page, shop.email);
  await expectRow(page, shop.p.salt, '47 Pack');
  expect(wcn(await movesOf(page, shop.p.salt))).toEqual(SALT_MOVES);
  await sell(cashier.api, [[shop.p.salt, 5]], { heldSaleId: held.id }); // the held bill is opened and paid in cash
  await page.reload();
  await expectRow(page, shop.p.salt, '42 Pack');
  expect(wcn(await movesOf(page, shop.p.salt))).toEqual([['Sale', '-5', ''], ...SALT_MOVES]);
});

test('GSTK-05 selling more than in stock shows stock below 0 (edge)', async ({ page }) => {
  const shop = await start(page, (s) => sellAsCashier(s, [[s.p.biscuits, 2]])); // no stock check at billing
  await expectRow(page, shop.p.biscuits, '-2 Pack', { value: '₹0.00', low: false });
  await expect(stockCell(page, shop.p.biscuits)).toHaveClass(/text-danger/);
});

test('GSTK-06 stock count lower than the system stock', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await start(page, (s) => sellAsCashier(s, [[s.p.salt, 3]]));
  const dialog = await openDialog(page, 'Count', shop.p.salt);
  await expect(dialog.getByLabel('Counted on the shelf (Pack)')).toBeVisible();
  await expect(dialog.getByLabel('Note', { exact: true })).toBeVisible();
  await save(dialog, '45', 'Shelf count');
  await toast(page, 'Salt 1 kg: stock is now 45 Pack.');
  await expect(dialog).toBeHidden();
  await expectRow(page, shop.p.salt, '45 Pack', { value: '₹900.00' });
  const rows = await movesOf(page, shop.p.salt);
  expect(wcn(rows)).toEqual([['Stock count', '-2', 'Shelf count'], ...SALT_MOVES]);
  expect(rows[0][4]).toMatch(byPerson({ email: shop.email, displayName: 'GE2E Stk Owner' }));
});

test('GSTK-07 a count equal to the stock adds no move', async ({ page }) => {
  const shop = await start(page, async (s) => ok(await count(s.api, s.p.salt, 45, 'Shelf count')));
  const before = (await movesApi(shop.api, shop.p.salt)).length;
  await act(page, 'Count', shop.p.salt, '45', undefined, 'Salt 1 kg: stock is now 45 Pack.');
  await expectRow(page, shop.p.salt, '45 Pack');
  expect(await movesApi(shop.api, shop.p.salt)).toHaveLength(before);
  await expect((await openDialog(page, 'Moves of', shop.p.salt)).locator('tbody tr')).toHaveCount(before);
});

test('GSTK-08 count a loose (kg) product, and count to 0', async ({ page }) => {
  const shop = await start(page, (s) => sellAsCashier(s, [[s.p.biscuits, 2]])); // Biscuits at -2 Pack
  const dialog = await openDialog(page, 'Count', shop.p.sugar);
  await expect(dialog.getByLabel('Counted on the shelf (Kg)')).toBeVisible();
  await save(dialog, '12.5');
  await toast(page, 'Sugar loose: stock is now 12.500 Kg.');
  await expectRow(page, shop.p.sugar, '12.500 Kg', { value: '₹0.00' }); // no cost price yet
  await sellAsCashier(shop, [[shop.p.sugar, 1.25]]);
  await page.reload();
  await expectRow(page, shop.p.sugar, '11.250 Kg');
  await act(page, 'Count', shop.p.biscuits, '0', undefined, 'Biscuits 250 g: stock is now 0 Pack.');
  await expectRow(page, shop.p.biscuits, '0 Pack');
  await expect(stockCell(page, shop.p.biscuits)).not.toHaveClass(/text-danger/);
  expect(wcn(await movesOf(page, shop.p.biscuits))[0]).toEqual(['Stock count', '+2', '']);
});

test('GSTK-09 checks on stock count (neg)', async ({ page }) => {
  const shop = await start(page);
  let dialog = await openDialog(page, 'Count', shop.p.salt);
  await expect(dialog.getByLabel('Note', { exact: true })).toHaveAttribute('maxlength', '80');
  await refuses(dialog, [['', 'Type the quantity.'], ['ten', NUMBERS], ['-1', NUMBERS], ['1.5', WHOLE], ['100001', RANGE0], ['2.50', WHOLE]]);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  dialog = await openDialog(page, 'Count', shop.p.sugar);
  await refuses(dialog, [['0.7505', DECIMALS]]);
  await expectRow(page, shop.p.salt, '50 Pack'); // stock and moves unchanged
  expect(await movesApi(shop.api, shop.p.salt)).toHaveLength(1);
  await save(dialog, '0.750'); // accepted: trailing zeros are not decimals
  await toast(page, 'Sugar loose: stock is now 0.750 Kg.');
  await expectRefused(await count(shop.api, shop.p.salt, 1.5), 400, WHOLE); // the server refuses it too (API, neg)
});

test('GSTK-10 take damaged goods out with a reason', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await start(page, async (s) => ok(await count(s.api, s.p.sugar, 11.25)));
  const dialog = await openDialog(page, 'Damage of', shop.p.detergent);
  await expect(dialog.getByLabel('Damaged quantity (Pack)')).toBeVisible();
  await expect(dialog.getByLabel('Reason')).toBeVisible();
  await expect(dialog.getByText('For example expired or broken pack.')).toBeVisible();
  await save(dialog, '2', 'Broken pack');
  await toast(page, 'Detergent 1 kg: 2 Pack taken out as damaged.');
  await expectRow(page, shop.p.detergent, '8 Pack', { value: '₹880.00' });
  await act(page, 'Damage of', shop.p.sugar, '0.25', 'Wet bag', 'Sugar loose: 0.250 Kg taken out as damaged.');
  await expectRow(page, shop.p.sugar, '11.000 Kg');
  const movesDialog = await openDialog(page, 'Moves of', shop.p.detergent);
  expect(wcn(await moves(movesDialog))[0]).toEqual(['Damage', '-2', 'Broken pack']);
  await expect(firstChange(movesDialog)).toHaveClass(/text-danger/);
});

test('GSTK-11 checks on damage (neg)', async ({ page }) => {
  const shop = await start(page);
  const dialog = await openDialog(page, 'Damage of', shop.p.detergent);
  await expect(dialog.getByLabel('Reason')).toHaveAttribute('maxlength', '80');
  await refuses(dialog, [['', 'Type the quantity.', 'Broken'], ['0', RANGE], ['ten', NUMBERS], ['-2', NUMBERS], ['1.5', WHOLE],
    ['100001', RANGE], ['2', REASON, ''], ['2', REASON, '   ']]);
  await expectRow(page, shop.p.detergent, '10 Pack');
  expect(await movesApi(shop.api, shop.p.detergent)).toHaveLength(1);
  await expectRefused(await damage(shop.api, shop.p.detergent, 2, '  '), 400, REASON); // the server refuses it too (API, neg)
  expect(await stockOf(shop.api, shop.p.detergent)).toBe(10);
});

test('GSTK-12 damage more than in stock (edge)', async ({ page }) => {
  const shop = await start(page);
  // GAP03b (Mahesh, 15 Dec 2026): the dialog warns before stock goes below 0, and still saves.
  const dialog = await openDialog(page, 'Damage of', shop.p.biscuits);
  await qtyBox(dialog).fill('1');
  await expect(dialog.getByTestId('retail-damage-more')).toHaveText('This is more than the 0 Pack in stock, so stock will go below 0. Save only if the count was wrong.');
  await save(dialog, '1', 'Torn pack');
  await expect(dialog).toBeHidden();
  await toast(page, 'Biscuits 250 g: 1 Pack taken out as damaged.');
  await expectRow(page, shop.p.biscuits, '-1 Pack', { value: '₹0.00' });
  await expect(stockCell(page, shop.p.biscuits)).toHaveClass(/text-danger/);
});
