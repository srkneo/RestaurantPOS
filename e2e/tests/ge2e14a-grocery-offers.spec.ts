import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { OWNER_PASSWORD, ok, signIn } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import {
  addOffer, addProduct, changeProduct, groceryShop, openCounter, payOnScreen, qtyOf, rs, scan, scanBox, sell, staffOf, total,
  type Product, type Shop,
} from './support/grocery';

// GE2E14 (Mahesh, 15 Dec 2026): grocery test plan section 14 (GOFR-01 to GOFR-20), grocery offers (RTL11a, RTL11b, RTL11c, RTL04b).

interface Offer { id: number; name: string; kind: string; productId: number; productName: string; buy: number; free: number; price: number | null; isActive: boolean }
const BISCUITS = '8901000000033';
const SALT = '8901000000019';
const B2G1 = 'Buy 2 get 1 free';
const b2g1 = (shop: Shop, extra: Record<string, unknown> = {}) => addOffer(shop.api, { name: B2G1, kind: 'buyget', productId: shop.p.biscuits.id, buy: 2, free: 1, ...extra });
const threeFor70 = (shop: Shop) => addOffer(shop.api, { name: '3 for ₹70', kind: 'multi', productId: shop.p.salt.id, buy: 3, price: 70 });
const offersOf = async (api: APIRequestContext, query = '?all=true'): Promise<Offer[]> => ok(await api.get(`/api/retail/offers${query}`));
const offerNamed = async (api: APIRequestContext, name: string) => (await offersOf(api)).find((o) => o.name === name)!;
// Switches an offer on or off through the API (the PUT needs the whole offer).
async function switchOffer(api: APIRequestContext, name: string, isActive: boolean) {
  const o = await offerNamed(api, name);
  await ok(await api.put(`/api/retail/offers/${o.id}`, { data: { name: o.name, kind: o.kind, productId: o.productId, buy: o.buy, free: o.free, price: o.price, isActive } }));
}

// --- Offers screen ---
const dialog = (page: Page) => page.getByRole('dialog');
const rowOf = (page: Page, name: string) => page.locator('tbody tr').filter({ has: page.getByRole('cell', { name, exact: true }) });
const cells = (page: Page, name: string, product: string, deal: string, state: string) =>
  expect(rowOf(page, name).getByRole('cell')).toHaveText([name, product, deal, state, 'Change']);

const heading = (page: Page) => page.getByRole('heading', { name: 'Product offers' });
async function openOffers(page: Page, email: string, password = OWNER_PASSWORD) {
  await signIn(page, email, password);
  await page.goto('/retail/offers');
  await expect(heading(page)).toBeVisible({ timeout: 10_000 });
}
async function search(page: Page, text: string, enter = false) {
  await dialog(page).getByLabel('Find the product (name or code)').fill(text);
  if (enter) await dialog(page).getByLabel('Find the product (name or code)').press('Enter');
  else await dialog(page).getByRole('button', { name: 'Find', exact: true }).click();
}
interface Form { name?: string; find?: [string, string]; multi?: boolean; buy?: string; free?: string; price?: string; on?: boolean }
async function fill(page: Page, f: Form) {
  const d = dialog(page);
  if (f.name !== undefined) await d.getByLabel('Offer name').fill(f.name);
  if (f.find) {
    await search(page, f.find[0]);
    await d.getByRole('button', { name: `Pick ${f.find[1]}` }).click();
  }
  if (f.multi !== undefined) await d.getByLabel('Kind of offer').selectOption({ label: f.multi ? 'A price for many' : 'Buy some, get some free' });
  const multi = (await d.getByLabel('Kind of offer').inputValue()) === 'multi';
  if (f.buy !== undefined) await d.getByLabel(multi ? 'Pieces together' : 'Customer buys (pieces)').fill(f.buy);
  if (f.free !== undefined) await d.getByLabel('Gets free (pieces)').fill(f.free);
  if (f.price !== undefined) await d.getByLabel('Price for them (₹)').fill(f.price);
  if (f.on !== undefined) await d.getByLabel('Offer is on').setChecked(f.on);
}
async function save(page: Page, f: Form = {}) {
  await fill(page, f);
  await dialog(page).getByRole('button', { name: 'Save offer' }).click();
}
const change = (page: Page, name: string) => page.getByRole('button', { name: `Change ${name}`, exact: true }).click();
// Offers sent to the server from the page (POST or PUT).
function watchWrites(page: Page, writes: string[] = []) {
  page.on('request', (r) => { if (r.url().includes('/api/retail/offers') && r.method() !== 'GET') writes.push(r.method()); });
  return writes;
}

// --- Counter ---
const lineOf = (page: Page, p: Product) => page.getByTestId(`retail-line-${p.id}`);
const amountOf = (page: Page, p: Product) => lineOf(page, p).getByRole('cell').nth(4);
const tagOf = (page: Page, p: Product) => page.getByTestId(`retail-offer-tag-${p.id}`);
async function counterAsCashier(page: Page, shop: Shop, ...codes: string[]) {
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  for (const code of codes) await scan(page, code);
  return cashier;
}
async function counterAsOwner(page: Page, shop: Shop, ...codes: string[]) {
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/billing');
  for (const code of codes) await scan(page, code);
}
// The line of a product at the counter: its amount, and its offer tag or none.
async function expectLine(page: Page, p: Product, amount: number, tag: string | null) {
  await expect(amountOf(page, p)).toHaveText(rs(amount));
  if (tag) await expect(tagOf(page, p)).toHaveText(tag);
  else await expect(tagOf(page, p)).toHaveCount(0);
}
// Plan GOFR-12 and GOFR-13 tables: [quantity, offer saving, line].
async function offerTable(page: Page, p: Product, offer: string, rows: number[][]) {
  for (const [qty, saving, line] of rows) {
    await qtyOf(page, p.name).fill(String(qty));
    await expectLine(page, p, line, saving ? `${offer}: you save ${rs(saving)}` : null);
    await expect(total(page)).toHaveText(rs(line));
  }
}

test('GOFR-01 add a buy-and-get-free offer', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr');
  await openOffers(page, shop.email);
  await expect(page.getByText(/buy 2 get 1 free/)).toBeVisible();
  await page.getByRole('button', { name: 'Add offer' }).click();
  await expect(page.getByRole('dialog', { name: 'Add an offer' })).toBeVisible();
  await fill(page, { name: B2G1 });
  await search(page, 'Biscuits');
  await expect(dialog(page).getByRole('listitem').filter({ hasText: 'Biscuits 250 g' })).toContainText('Biscuits 250 g · ₹30.00');
  await dialog(page).getByRole('button', { name: 'Pick Biscuits 250 g' }).click();
  await expect(page.getByTestId('retail-offer-product')).toHaveText('Product: Biscuits 250 g (₹30.00 each)');
  await save(page, { multi: false, buy: '2', free: '1', on: true });
  await expect(page.getByText(`${B2G1} saved.`)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await cells(page, B2G1, 'Biscuits 250 g', B2G1, 'On');
});

test('GOFR-02 a price for many must be below today\'s price', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr');
  await openOffers(page, shop.email);
  const writes = watchWrites(page);
  await page.getByRole('button', { name: 'Add offer' }).click();
  await fill(page, { name: '3 for ₹70', find: ['Salt', 'Salt 1 kg'], multi: true });
  // The kind swaps the fields.
  await expect(dialog(page).getByLabel('Pieces together')).toBeVisible();
  await expect(dialog(page).getByLabel('Price for them (₹)')).toBeVisible();
  await expect(dialog(page).getByLabel('Gets free (pieces)')).toHaveCount(0);
  await save(page, { buy: '3', price: '75' });
  await expect(dialog(page).getByRole('alert')).toHaveText('The price for 3 must be below ₹75.00, what 3 cost now.');
  expect(writes).toEqual([]);
  await save(page, { price: '70' });
  await expect(page.getByText('3 for ₹70 saved.')).toBeVisible();
  await cells(page, '3 for ₹70', 'Salt 1 kg', '3 for ₹70.00', 'On');
});

test('GOFR-03 offer form checks (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr');
  await openOffers(page, shop.email);
  const writes = watchWrites(page);
  await page.getByRole('button', { name: 'Add offer' }).click();
  const alert = dialog(page).getByRole('alert');
  // 2: no product picked.
  await save(page, { name: 'Deal' });
  await expect(alert).toHaveText('Find and pick the product first.');
  await expect(page.getByTestId('retail-offer-product')).toHaveText('No product picked yet.');
  // 1: blank name.
  await save(page, { name: '', find: ['Biscuits', 'Biscuits 250 g'] });
  await expect(alert).toHaveText('Enter an offer name of at most 60 characters.');
  // 3 to 6: buy and free.
  for (const f of [{ buy: '2', free: '0' }, { buy: '100', free: '1' }, { buy: '1.5' }, { buy: 'two' }]) {
    await save(page, { name: 'Deal', multi: false, ...f });
    await expect(alert).toHaveText('Buy and free must each be 1 to 99 pieces.');
  }
  // 7 and 8: pieces together.
  for (const buy of ['1', '100']) {
    await save(page, { multi: true, buy, price: '50' });
    await expect(alert).toHaveText('A price for many needs 2 to 99 pieces.');
  }
  // 9 to 11: the price.
  for (const price of ['', '0', '69.999']) {
    await save(page, { buy: '3', price });
    await expect(alert).toHaveText('Enter the offer price (more than ₹0, at most 2 decimals).');
  }
  expect(writes).toEqual([]);
  await expect(dialog(page)).toBeVisible();
  // 12: the name box stops at 60 characters.
  await dialog(page).getByLabel('Offer name').fill('');
  await dialog(page).getByLabel('Offer name').pressSequentially('x'.repeat(61));
  await expect(dialog(page).getByLabel('Offer name')).toHaveValue('x'.repeat(60));
  expect(await offersOf(shop.api)).toEqual([]);
});

test('GOFR-04 product search in the offer dialog', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr');
  for (let i = 1; i <= 10; i++) await addProduct(shop.api, { name: `Atta pack ${i}`, barcodes: [], mrp: 60, sellingPrice: 55, gstRate: 5, hsn: '1101', unit: 'pack' });
  await openOffers(page, shop.email);
  await page.getByRole('button', { name: 'Add offer' }).click();
  const d = dialog(page);
  // Loose goods are left out; Enter in the box also searches.
  for (const text of ['Sugar', 'zzz']) {
    await search(page, text, true);
    await expect(d.getByText('No product sold by the piece or pack was found.')).toBeVisible();
  }
  await search(page, BISCUITS);
  await expect(d.getByRole('button', { name: /^Pick / })).toHaveCount(1);
  await expect(d.getByRole('button', { name: 'Pick Biscuits 250 g' })).toBeVisible();
  await search(page, 'a', true);
  await expect(d.getByRole('button', { name: /^Pick / })).toHaveCount(8);
  for (const item of await d.getByRole('listitem').all()) await expect(item).toHaveText(/^.+ · ₹\d+\.\d{2}\s*Pick$/);
  await expect(d.getByRole('button', { name: 'Pick Sugar loose' })).toHaveCount(0);
});

test('GOFR-05 one offer on per product (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr', { offers: true });
  await openOffers(page, shop.email);
  await page.getByRole('button', { name: 'Add offer' }).click();
  await save(page, { name: '3 for ₹80', find: ['Biscuits', 'Biscuits 250 g'], multi: true, buy: '3', price: '80', on: true });
  await expect(dialog(page).getByRole('alert')).toHaveText('Biscuits 250 g already has an offer on. Switch that one off first.');
  expect(await offersOf(shop.api)).toHaveLength(2);
  await save(page, { on: false });
  await expect(page.getByText('3 for ₹80 saved.')).toBeVisible();
  await cells(page, '3 for ₹80', 'Biscuits 250 g', '3 for ₹80.00', 'Off');
  // The counter still uses only Buy 2 get 1 free.
  const bill = await ok(await shop.api.post('/api/retail/sales/quote', { data: { lines: [{ productId: shop.p.biscuits.id, quantity: 3 }] } }));
  expect(bill.total).toBe(60);
  expect(bill.lines[0].offerName).toBe(B2G1);
});

test('GOFR-06 change an offer', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr', { offers: true });
  await openOffers(page, shop.email);
  await change(page, '3 for ₹70');
  const d = page.getByRole('dialog', { name: 'Change the offer' });
  await expect(d.getByLabel('Offer name')).toHaveValue('3 for ₹70');
  await expect(d.getByTestId('retail-offer-product')).toHaveText('Product: Salt 1 kg (₹25.00 each)');
  await expect(d.getByLabel('Kind of offer').locator('option:checked')).toHaveText('A price for many');
  await expect(d.getByLabel('Pieces together')).toHaveValue('3');
  await expect(d.getByLabel('Price for them (₹)')).toHaveValue('70');
  await expect(d.getByLabel('Offer is on')).toBeChecked();
  await save(page, { price: '72' });
  await expect(page.getByText('3 for ₹70 saved.')).toBeVisible();
  await cells(page, '3 for ₹70', 'Salt 1 kg', '3 for ₹72.00', 'On');
  await change(page, '3 for ₹70');
  await save(page, { price: '70' });
  await cells(page, '3 for ₹70', 'Salt 1 kg', '3 for ₹70.00', 'On');
  await expect(page.locator('tbody tr')).toHaveCount(2);
});

test('GOFR-07 switch an offer off and on', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr', { offers: true });
  await addOffer(shop.api, { name: '3 for ₹80', kind: 'multi', productId: shop.p.biscuits.id, buy: 3, price: 80, isActive: false });
  await openOffers(page, shop.email);
  await change(page, B2G1);
  await save(page, { on: false });
  await cells(page, B2G1, 'Biscuits 250 g', B2G1, 'Off');
  // 2: the counter (reloaded) bills full price.
  await page.goto('/retail/billing');
  await scan(page, `3*${BISCUITS}`);
  await expectLine(page, shop.p.biscuits, 90, null);
  // 3: now 3 for ₹80 can go on.
  await page.goto('/retail/offers');
  await change(page, '3 for ₹80');
  await save(page, { on: true });
  await cells(page, '3 for ₹80', 'Biscuits 250 g', '3 for ₹80.00', 'On');
  // 4: Buy 2 get 1 free can't go on while 3 for ₹80 is on; switch that off first.
  await change(page, B2G1);
  await save(page, { on: true });
  await expect(dialog(page).getByRole('alert')).toHaveText('Biscuits 250 g already has an offer on. Switch that one off first.');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await change(page, '3 for ₹80');
  await save(page, { on: false });
  await cells(page, '3 for ₹80', 'Biscuits 250 g', '3 for ₹80.00', 'Off');
  await change(page, B2G1);
  await save(page, { on: true });
  await cells(page, B2G1, 'Biscuits 250 g', B2G1, 'On');
});

test('GOFR-08 an offer that no longer beats today\'s price (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr', { offers: true });
  await ok(await changeProduct(shop.api, shop.p.salt, { sellingPrice: 23 }));
  await counterAsOwner(page, shop, `3*${SALT}`);
  await expectLine(page, shop.p.salt, 69, null);

  await page.goto('/retail/offers');
  await change(page, '3 for ₹70');
  await save(page);
  await expect(dialog(page).getByRole('alert')).toHaveText('The price for 3 must be below ₹69.00, what 3 cost now.');
  expect((await offerNamed(shop.api, '3 for ₹70')).isActive).toBe(true);
  // Switching off is always allowed.
  await save(page, { on: false });
  await cells(page, '3 for ₹70', 'Salt 1 kg', '3 for ₹70.00', 'Off');
});

test('GOFR-09 the server checks offers like the screen (API, neg)', async () => {
  const shop = await groceryShop('GE2E Ofr', { products: ['salt', 'biscuits', 'sugar'] });
  const salt = shop.p.salt.id;
  const biscuits = shop.p.biscuits.id;
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ name: ' ', kind: 'buyget', productId: biscuits, buy: 2, free: 1 }, 'Enter an offer name of at most 60 characters.'],
    [{ name: 'Half off', kind: 'percent', productId: biscuits, buy: 2 }, 'Choose the kind of offer: buy and get free, or a price for many.'],
    [{ name: 'Deal', kind: 'buyget', productId: 999999, buy: 2, free: 1 }, 'Choose a product that is on sale.'],
    [{ name: 'Deal', kind: 'buyget', productId: shop.p.sugar.id, buy: 2, free: 1 }, 'Offers work only for products sold by the piece or pack.'],
    [{ name: 'Deal', kind: 'buyget', productId: biscuits, buy: 2, free: 0 }, 'Buy and free must each be 1 to 99 pieces.'],
    [{ name: 'Deal', kind: 'buyget', productId: biscuits, buy: 100, free: 1 }, 'Buy and free must each be 1 to 99 pieces.'],
    [{ name: 'Deal', kind: 'multi', productId: biscuits, buy: 1, price: 30 }, 'A price for many needs 2 to 99 pieces.'],
    [{ name: 'Deal', kind: 'multi', productId: biscuits, buy: 3, price: 0 }, 'Enter the offer price (more than ₹0).'],
    [{ name: 'Deal', kind: 'multi', productId: biscuits, buy: 3, price: 69.999 }, 'The offer price can have at most 2 decimals.'],
    [{ name: 'Deal', kind: 'multi', productId: salt, buy: 3, price: 75 }, 'The price for 3 must be below ₹75.00, what 3 cost now.'],
  ];
  for (const [data, message] of cases) await expectRefused(await shop.api.post('/api/retail/offers', { data: { isActive: true, ...data } }), 400, message);
  const good = { name: 'Deal', kind: 'buyget', productId: biscuits, buy: 2, free: 1, isActive: true };
  expect((await shop.api.put('/api/retail/offers/999999', { data: good })).status()).toBe(404);
  const cashier = await staffOf(shop, 'cashier');
  expect((await (await apiAs(cashier.email, cashier.password)).post('/api/retail/offers', { data: good })).status()).toBe(403);
  expect(await offersOf(shop.api)).toEqual([]);
});

test('GOFR-10 owner and manager change offers; cashiers only see the ones that are on', async ({ page, browser }) => {
  const shop = await groceryShop('GE2E Ofr', { products: ['salt', 'biscuits'] });
  await b2g1(shop, { isActive: false });
  // 1: the manager adds and changes an offer from Products & stock ▾ → Offers.
  const manager = await staffOf(shop, 'manager');
  await signIn(page, manager.email, manager.password);
  await page.getByRole('button', { name: 'Products & stock' }).click();
  await page.getByRole('link', { name: 'Offers', exact: true }).click();
  await expect(heading(page)).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Add offer' }).click();
  await save(page, { name: '3 for ₹70', find: ['Salt', 'Salt 1 kg'], multi: true, buy: '3', price: '70' });
  await cells(page, '3 for ₹70', 'Salt 1 kg', '3 for ₹70.00', 'On');
  await change(page, '3 for ₹70');
  await save(page, { price: '72' });
  await cells(page, '3 for ₹70', 'Salt 1 kg', '3 for ₹72.00', 'On');
  await expect(page.getByRole('button', { name: /Delete|Remove/ })).toHaveCount(0);

  // 2: no menu item and no page for a cashier.
  const till = await (await browser.newContext()).newPage();
  const cashier = await counterAsCashier(till, shop);
  const group = till.getByRole('button', { name: 'Products & stock' });
  if (await group.count()) await group.click();
  await expect(till.getByRole('link', { name: 'Offers', exact: true })).toHaveCount(0);
  await till.goto('/retail/offers');
  await till.waitForLoadState('networkidle');
  await expect(heading(till)).toHaveCount(0);
  await expect(till.getByRole('button', { name: 'Add offer' })).toHaveCount(0);

  // 3: the cashier's list has only the offers that are on, with or without all=true. 4: the owner's has all, on first.
  const cashierApi = await apiAs(cashier.email, cashier.password);
  for (const query of ['', '?all=true']) expect((await offersOf(cashierApi, query)).map((o) => o.name)).toEqual(['3 for ₹70']);
  const all = await offersOf(shop.api);
  expect(all.map((o) => [o.name, o.isActive])).toEqual([['3 for ₹70', true], [B2G1, false]]);
  // No delete anywhere.
  expect((await shop.api.delete(`/api/retail/offers/${all[0].id}`)).ok()).toBe(false);
  expect(await offersOf(shop.api)).toHaveLength(2);
});
