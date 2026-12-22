import { test, expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';
import { OWNER_PASSWORD, ok, platformApi, signIn, uid } from './support/pos';
import { apiAs, errorOf, newBusiness } from './support/biz';
import { BAD_CHECK, PRODUCTS, addProduct, changeProduct, groceryShop, staffOf, uniqueEan, type ProductKey, type Shop } from './support/grocery';

// GE2E03 (Mahesh, 15 Dec 2026): grocery test plan section 3 (GCAT-01 to GCAT-22), shared product catalog (RTL05b, RTL05c).
// The catalog and review list are shared by every business: every maker barcode is a fresh uniqueEan(), and "Test Kirana" /
// "Other Kirana" are fresh grocery shops per test. The review list has no screen, so platform steps use the API.
// Every grocery shop of the earlier specs adds about 6 waiting rows; the review list shows the newest 100 first (fix task
// FIX02), so a test's own rows are listed.

type Row = {
  id: number; fromTenantId: number; fromShop: string | null; barcode: string; name: string; localName: string | null; unit: string;
  hsn: string | null; gstRate: number; mrp: number | null; status: string; createdAt: string; inCatalog: boolean;
};
type Codes = { salt: string; butter: string; biscuits: string; biscuits2: string; detergent: string; rice: string };

const NOT_EAN = "The shared catalog has only makers' 13-digit EAN barcodes.";
const MISSING = 'This barcode is not in the shared product list yet. Type the details; after you save, it goes for review.';
const HINT = 'We fill the name, HSN, GST and last MRP from the shared product list. You type your price.';
const NETWORK = 'No connection. Check the network and try again.'; // pos.networkError in en.json
const filledSeen = (date: string) => `Filled from the shared product list. MRP last seen on ${date}: check it on the pack and type your price.`;
const DECIDED = 'This suggestion is already decided.';
const NO_SUCH_ID = 2_000_000_000; // the plan's id 9999 may exist in a shared test database

const used = new Set<string>();
// A fresh maker barcode, never repeated inside this run.
function ean(prefix = '890') {
  let code: string;
  do code = uniqueEan(prefix); while (used.has(code));
  return used.add(code), code;
}
const codes = (): Codes => ({ salt: ean(), butter: ean(), biscuits: ean(), biscuits2: ean(), detergent: ean(), rice: ean() });

// A grocery shop with the plan's products P1-P6 (as asked), each with fresh maker barcodes instead of 8901000000019...
async function kirana(prefix: string, keys: ProductKey[], c: Codes = codes(), patch: Record<string, Record<string, unknown>> = {}) {
  const shop = await groceryShop(prefix, { products: [] });
  for (const key of keys) {
    const barcodes = key === 'biscuits' ? [c.biscuits, c.biscuits2] : key === 'sugar' || key === 'papad' ? [] : [c[key as keyof Codes]];
    shop.p[key] = await addProduct(shop.api, { ...PRODUCTS[key], barcodes, ...(patch[key] ?? {}) });
  }
  return { shop, c };
}
const otherKirana = () => groceryShop('GE2E Cat Other', { products: [] });

let platform: APIRequestContext;
test.beforeAll(async () => { platform = await platformApi(); });
test.afterAll(async () => { await platform.dispose(); });

const list = async (status?: string): Promise<Row[]> => ok(await platform.get(`/api/catalog/suggestions${status ? `?status=${status}` : ''}`));
const rowsOf = async (code: string, status = 'waiting', shop?: Shop) =>
  (await list(status)).filter((r) => r.barcode === code && (!shop || r.fromShop === shop.name));
async function rowOf(shop: Shop, code: string, status = 'waiting') {
  const rows = await rowsOf(code, status, shop);
  expect(rows, `${status} row for ${code} from ${shop.name}`).toHaveLength(1);
  return rows[0];
}
const approve = (id: number, data: Record<string, unknown> = {}) => platform.post(`/api/catalog/suggestions/${id}/approve`, { data });
const reject = (id: number) => platform.post(`/api/catalog/suggestions/${id}/reject`);
const approveCode = async (shop: Shop, code: string, data: Record<string, unknown> = {}) => ok(await approve((await rowOf(shop, code)).id, data));
const noPrices = (o: Record<string, unknown>) => expect(Object.keys(o).filter((k) => k === 'sellingPrice' || k === 'costPrice')).toEqual([]);
// A refused call: exact status and, when given, the exact message.
async function refused(res: APIResponse, status: number, message?: string) {
  expect(res.status(), res.url()).toBe(status);
  if (message !== undefined) expect(await errorOf(res)).toBe(message);
}

// Products & stock > Grocery products > Add product, as the shop owner. Returns the scan box.
async function openAdd(page: Page, shop: Shop) {
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/products');
  await page.getByRole('button', { name: 'Add product' }).click({ timeout: 10_000 });
  return page.getByLabel("Scan the maker's barcode");
}
const lookupArea = (page: Page) => page.getByTestId('retail-catalog-lookup');
const fillButton = (page: Page) => page.getByRole('button', { name: 'Fill', exact: true });
const note = (page: Page) => lookupArea(page).getByRole('status');
// The red alert under the scan box.
async function expectAlert(page: Page, text: string) {
  await expect(lookupArea(page).getByRole('alert')).toHaveText(text);
  await expect(lookupArea(page).getByRole('alert')).toHaveClass(/text-danger/);
}
const FIELDS = {
  name: 'Product name', local: 'Name in Gujarati or Hindi', hsn: 'HSN code', gst: 'GST rate (included in price)', unit: 'Sold by',
  mrp: 'MRP (₹)', price: 'Selling price (₹)', codes: 'Barcodes (one per line)',
};
type Field = keyof typeof FIELDS;
const field = (page: Page, key: Field) => page.getByLabel(FIELDS[key]);
async function expectForm(page: Page, want: Partial<Record<Field, string>>) {
  for (const [key, value] of Object.entries(want)) await expect(field(page, key as Field), key).toHaveValue(value);
}

test('GCAT-01 new maker barcodes go to the review list without shop prices', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['salt', 'butter', 'biscuits', 'detergent', 'sugar', 'rice']);
  await addProduct(shop.api, { name: 'Own pack', mrp: 10, sellingPrice: 10, gstRate: 5, unit: 'pack', barcodes: ['OWN-9', 'X12'] });
  const mine = (await list()).filter((r) => r.fromShop === shop.name);
  expect(mine.map((r) => r.barcode).sort()).toEqual([c.salt, c.butter, c.biscuits, c.biscuits2, c.detergent, c.rice].sort());
  for (const r of mine) {
    expect(r).toMatchObject({ fromTenantId: shop.id, status: 'waiting', inCatalog: false });
    noPrices(r);
  }
  expect(mine.find((r) => r.barcode === c.salt)).toMatchObject({ name: 'Salt 1 kg', unit: 'pack', hsn: '2501', gstRate: 5, mrp: 28 });
  for (const code of [c.biscuits, c.biscuits2]) expect(mine.find((r) => r.barcode === code)?.name).toBe('Biscuits 250 g');
  expect(mine.some((r) => r.name === 'Sugar loose' || r.barcode === 'OWN-9' || r.barcode === 'X12')).toBe(false);
});

test('GCAT-02 a barcode waits only once per shop', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['biscuits']);
  await ok(await changeProduct(shop.api, shop.p.biscuits, { barcodes: [c.biscuits] }));
  await addProduct(shop.api, { ...PRODUCTS.biscuits, name: 'Biscuits 250 g promo', barcodes: [c.biscuits2] });
  expect(await rowsOf(c.biscuits2, 'waiting', shop)).toHaveLength(1);
});

test('GCAT-03 a second shop adding the same product makes its own row', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['butter']);
  const other = await otherKirana();
  await addProduct(other.api, { ...PRODUCTS.butter, name: 'Butter 100g', sellingPrice: 57, barcodes: [c.butter] });
  expect((await rowsOf(c.butter)).map((r) => r.fromShop).sort()).toEqual([shop.name, other.name].sort());
});

test('GCAT-04 review list filter (API, neg)', async () => {
  const { c } = await kirana('GE2E Cat', ['salt']);
  // A shared database is never empty, so "empty at first" is checked for this shop's new barcode.
  for (const status of ['approved', 'rejected']) {
    const rows = await list(status);
    expect(rows.every((r) => r.status === status)).toBe(true);
    expect(rows.some((r) => r.barcode === c.salt)).toBe(false);
  }
  expect((await list('Waiting')).map((r) => r.id)).toEqual((await list()).map((r) => r.id));
  await refused(await platform.get('/api/catalog/suggestions?status=maybe'), 400, 'Status must be waiting, approved or rejected.');
});

test('GCAT-05 approving fills the catalog and answers the other shop too', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['butter']);
  const other = await otherKirana();
  await addProduct(other.api, { ...PRODUCTS.butter, name: 'Butter 100g', sellingPrice: 57, barcodes: [c.butter] });
  const row = await rowOf(shop, c.butter);
  const item = await ok(await approve(row.id, { brand: 'Amul', packSize: '100 g', category: 'Dairy' }));
  expect(item).toMatchObject({
    barcode: c.butter, name: 'Butter 100 g', brand: 'Amul', packSize: '100 g', category: 'Dairy', hsn: '0405', gstRate: 12,
    lastMrp: 58, mrpSeenOn: row.createdAt.slice(0, 10),
  });
  noPrices(item);
  expect(await rowsOf(c.butter)).toHaveLength(0);
  const approved = await rowsOf(c.butter, 'approved');
  expect(approved.map((r) => r.fromShop).sort()).toEqual([shop.name, other.name].sort());
  expect(approved.every((r) => r.inCatalog)).toBe(true);
});

test('GCAT-06 approving with no changes takes the shop data', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['salt', 'biscuits', 'detergent']);
  const salt = await approveCode(shop, c.salt);
  expect(salt).toMatchObject({ name: 'Salt 1 kg', hsn: '2501', gstRate: 5, unit: 'pack', lastMrp: 28, brand: null, packSize: null, category: null });
  expect(await approveCode(shop, c.biscuits)).toMatchObject({ name: 'Biscuits 250 g', hsn: '1905', gstRate: 18, unit: 'pack', lastMrp: 30, brand: null });
  expect(await approveCode(shop, c.detergent)).toMatchObject({ name: 'Detergent 1 kg', hsn: '3402', gstRate: 18, unit: 'pack', lastMrp: 140, category: null });
});

test('GCAT-07 approve checks every field (API, neg)', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['biscuits']);
  const row = await rowOf(shop, c.biscuits2);
  const bad: Array<[Record<string, unknown>, string]> = [
    [{ gstRate: 7 }, 'GST rate must be one of the GST slabs.'], [{ hsn: '34A1' }, 'HSN must be 4, 6 or 8 digits.'],
    [{ mrp: -1 }, 'MRP must be more than 0 and at most 10,00,000.'], [{ mrp: 1000001 }, 'MRP must be more than 0 and at most 10,00,000.'],
    [{ unit: 'box' }, 'Unit must be piece, kg, litre or pack.'], [{ brand: 'B'.repeat(101) }, 'Brand must be at most 100 characters.'],
    [{ packSize: 'P'.repeat(41) }, 'Pack size must be at most 40 characters.'], [{ category: 'C'.repeat(61) }, 'Category must be at most 60 characters.'],
    [{ localName: 'L'.repeat(201) }, 'Local name must be at most 200 characters.'], [{ name: 'N'.repeat(201) }, 'Name must be 1 to 200 characters.'],
  ];
  for (const [body, message] of bad) await refused(await approve(row.id, body), 400, message);
  expect((await rowOf(shop, c.biscuits2)).status).toBe('waiting');
  await refused(await shop.api.get(`/api/catalog/barcode/${c.biscuits2}`), 404);
});

test('GCAT-08 decided or missing suggestion (API, neg)', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['butter']);
  const row = await rowOf(shop, c.butter);
  await ok(await approve(row.id));
  await refused(await approve(row.id), 409, DECIDED);
  await refused(await approve(NO_SUCH_ID), 404);
  await refused(await reject(NO_SUCH_ID), 404);
});

test('GCAT-09 a rejected product stays out of the catalog', async ({ page }) => {
  const { shop, c } = await kirana('GE2E Cat', ['rice']);
  const row = await rowOf(shop, c.rice);
  const res = await reject(row.id);
  expect(res.status()).toBe(204);
  expect(await res.text()).toBe('');
  await refused(await reject(row.id), 409, DECIDED);
  await refused(await approve(row.id), 409, DECIDED);
  expect(await rowsOf(c.rice, 'rejected', shop)).toHaveLength(1);
  // Step 5: the owner scans the rejected barcode in Add product.
  const box = await openAdd(page, shop);
  await box.fill(c.rice);
  await box.press('Enter');
  await expect(note(page)).toHaveText(MISSING);
});

test('GCAT-10 after a rejection another shop can suggest again', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['rice']);
  await ok(await reject((await rowOf(shop, c.rice)).id));
  const other = await otherKirana();
  await addProduct(other.api, { ...PRODUCTS.rice, name: 'Rice 5kg', barcodes: [c.rice] });
  const rows = await rowsOf(c.rice);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ fromShop: other.name, fromTenantId: other.id, status: 'waiting' });
});

test('GCAT-11 no new suggestion once the barcode is in the catalog', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['detergent']);
  await approveCode(shop, c.detergent);
  const other = await otherKirana();
  const saved = await addProduct(other.api, { ...PRODUCTS.detergent, name: 'Detergent 1kg', barcodes: [c.detergent] });
  expect(saved.barcodes).toEqual([c.detergent]);
  expect(await rowsOf(c.detergent)).toHaveLength(0);
});

test('GCAT-12 scanning a maker barcode fills the add form from the shared list', { tag: '@grocery-smoke' }, async ({ page }) => {
  test.setTimeout(120_000);
  const { shop, c } = await kirana('GE2E Cat', ['salt']);
  await approveCode(shop, c.salt);
  const other = await otherKirana();
  const seen = (await ok(await other.api.get(`/api/catalog/barcode/${c.salt}`))).mrpSeenOn as string;
  const box = await openAdd(page, other);
  await box.fill(c.salt);
  await box.press('Enter'); // a USB scanner sends Enter
  await expect(note(page)).toHaveText(filledSeen(seen));
  await expectForm(page, { name: 'Salt 1 kg', hsn: '2501', gst: '5', unit: 'pack', mrp: '28', price: '', codes: c.salt });
  await expect(box).toHaveValue('');
  // The Enter looked the code up; it did not save the form.
  await expect(page.getByRole('button', { name: 'Save product' })).toBeVisible();
  expect(await ok(await other.api.get('/api/retail/products?all=true'))).toEqual([]);
  // Step 3.
  await field(page, 'price').fill('27');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByText('Salt 1 kg saved.')).toBeVisible({ timeout: 10_000 });
  expect(await rowsOf(c.salt)).toHaveLength(0);
});

test('GCAT-13 Fill keeps what the owner already typed', async ({ page }) => {
  test.setTimeout(120_000);
  const { shop, c } = await kirana('GE2E Cat', ['butter']);
  await approveCode(shop, c.butter);
  const other = await otherKirana();
  const box = await openAdd(page, other);
  await field(page, 'name').fill('Butter small');
  await field(page, 'mrp').fill('60');
  await field(page, 'gst').selectOption('18');
  await field(page, 'unit').selectOption({ label: 'Kg' });
  await field(page, 'codes').fill('OWN-5');
  for (let i = 0; i < 2; i++) { // scanning the same code again does not add it twice
    await box.fill(c.butter);
    await fillButton(page).click();
    await expect(note(page)).toContainText('Filled from the shared product list.');
    await expectForm(page, { name: 'Butter small', mrp: '60', hsn: '0405', gst: '12', unit: 'piece', local: '', codes: `OWN-5\n${c.butter}` });
  }
});

test('GCAT-14 unknown maker barcode is kept and goes for review after saving (neg)', async ({ page }) => {
  const shop = await otherKirana();
  const code = ean('200'); // like the plan's 2000000000015: valid EAN-13, in no list
  const box = await openAdd(page, shop);
  await box.fill(code);
  await box.press('Enter');
  await expect(note(page)).toHaveText(MISSING);
  await expectForm(page, { codes: code, name: '', mrp: '', hsn: '', price: '' });
  await expect(box).toHaveValue('');
  for (const [key, value] of [['name', 'Shop pack'], ['mrp', '20'], ['price', '18']] as const) await field(page, key).fill(value);
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByText('Shop pack saved.')).toBeVisible({ timeout: 10_000 });
  expect((await rowOf(shop, code)).name).toBe('Shop pack');
});

test('GCAT-15 a code that is not a maker barcode is refused in the scan box (neg)', async ({ page }) => {
  const shop = await otherKirana();
  const box = await openAdd(page, shop);
  for (const code of ['12345', BAD_CHECK, 'SUG1']) {
    await box.fill(code);
    await box.press('Enter');
    await expectAlert(page, NOT_EAN);
    await expect(box).toHaveValue(code);
    await expectForm(page, { codes: '', name: '' });
  }
});

test('GCAT-16 scan box: Fill disabled when empty, cleared on reopen, absent when editing', async ({ page }) => {
  const { shop } = await kirana('GE2E Cat', ['salt']);
  const box = await openAdd(page, shop);
  await expect(fillButton(page)).toBeDisabled();
  await expect(lookupArea(page).getByText(HINT)).toBeVisible();
  await box.fill(ean());
  await fillButton(page).click();
  await expect(note(page)).toHaveText(MISSING);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Add product' }).click();
  await expect(box).toHaveValue('');
  await expect(note(page)).toHaveCount(0);
  await expectForm(page, { codes: '' });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await expectForm(page, { name: 'Salt 1 kg' });
  await expect(lookupArea(page)).toHaveCount(0);
  await expect(page.getByLabel("Scan the maker's barcode")).toHaveCount(0);
});

test('GCAT-17 lookup fails on the network (neg)', async ({ page }) => {
  test.setTimeout(120_000);
  const { shop, c } = await kirana('GE2E Cat', ['salt']);
  await approveCode(shop, c.salt);
  const other = await otherKirana();
  const box = await openAdd(page, other);
  await box.fill(c.salt);
  await page.route('**/api/catalog/barcode/**', (route) => route.abort());
  await fillButton(page).click();
  await expectAlert(page, NETWORK);
  await expectForm(page, { name: '', codes: '' });
  await expect(box).toHaveValue(c.salt);
  await page.unroute('**/api/catalog/barcode/**');
  await fillButton(page).click();
  await expect(note(page)).toContainText('Filled from the shared product list.');
  await expectForm(page, { name: 'Salt 1 kg' });
});

test('GCAT-18 manager looks up and searches the catalog (API)', async () => {
  const tag = uid(); // unique words, so the 20-row search answer always holds this test's item
  const c = codes();
  const { shop } = await kirana('GE2E Cat', ['butter'], c);
  await addProduct(shop.api, { ...PRODUCTS.rice, name: `Rice 5 kg ${tag}`, barcodes: [c.rice] });
  await approveCode(shop, c.butter, { name: `Butter 100 g ${tag}`, brand: `Amul ${tag}`, packSize: '100 g', category: 'Dairy', localName: `અમૂલ બટર ${tag}` });
  await ok(await reject((await rowOf(shop, c.rice)).id));
  const manager = await staffOf(shop, 'manager').then((m) => apiAs(m.email, m.password));
  const item = await ok(await manager.get(`/api/catalog/barcode/${c.butter}`));
  expect(item).toMatchObject({ barcode: c.butter, brand: `Amul ${tag}`, packSize: '100 g', category: 'Dairy', lastMrp: 58 });
  expect(item.mrpSeenOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  noPrices(item);
  const search = async (q: string) => (await ok(await manager.get(`/api/catalog?q=${encodeURIComponent(q)}`))) as Array<Record<string, unknown>>;
  for (const q of [`butter 100 g ${tag}`, `BUTTER 100 G ${tag.toUpperCase()}`, `AMUL ${tag.toUpperCase()}`, `અમૂલ બટર ${tag}`, c.butter]) {
    const rows = await search(q);
    expect(rows.map((r) => r.barcode), q).toEqual([c.butter]);
    noPrices(rows[0]);
  }
  expect(await search(`rice 5 kg ${tag}`)).toEqual([]);
  expect((await search('butter')).length).toBeLessThanOrEqual(20);
});

test('GCAT-19 lookup and search checks (API, neg)', async () => {
  const shop = await otherKirana();
  for (const code of ['12345', BAD_CHECK]) await refused(await shop.api.get(`/api/catalog/barcode/${code}`), 400, NOT_EAN);
  // A valid EAN not in the list (the plan's 2000000000022).
  await refused(await shop.api.get(`/api/catalog/barcode/${ean('200')}`), 404, 'This barcode is not in the shared catalog yet.');
  for (const url of ['/api/catalog?q=a', '/api/catalog']) await refused(await shop.api.get(url), 400, 'Type at least 2 letters to search the shared catalog.');
});

test('GCAT-20 only owners and managers look up, only the platform owner reviews (API, neg)', async () => {
  const shop = await otherKirana();
  const code = ean();
  const asCashier = await staffOf(shop, 'cashier').then((s) => apiAs(s.email, s.password));
  const manager = await staffOf(shop, 'manager');
  await refused(await asCashier.get(`/api/catalog/barcode/${code}`), 403);
  await refused(await asCashier.get('/api/catalog?q=salt'), 403);
  for (const api of [shop.api, await apiAs(manager.email, manager.password)]) {
    await refused(await api.get('/api/catalog/suggestions'), 403);
    await refused(await api.post('/api/catalog/suggestions/1/approve', { data: {} }), 403);
    await refused(await api.post('/api/catalog/suggestions/1/reject'), 403);
  }
  // Test Restaurant: grocery billing is off.
  const restaurant = await newBusiness('GE2E Cat Restaurant', { type: 'restaurant' });
  await refused(await restaurant.api.get(`/api/catalog/barcode/${code}`), 403);
});

test('GCAT-21 shop prices are never shared', async () => {
  const { shop, c } = await kirana('GE2E Cat', ['salt'], codes(), { salt: { sellingPrice: 26, costPrice: 20 } });
  const other = await otherKirana();
  await addProduct(other.api, { ...PRODUCTS.salt, sellingPrice: 27, costPrice: 21, barcodes: [c.salt] });
  const item = await approveCode(shop, c.salt);
  const seen = await ok(await other.api.get(`/api/catalog/barcode/${c.salt}`));
  expect(seen).toMatchObject({ lastMrp: 28, mrpSeenOn: item.mrpSeenOn });
  noPrices(seen);
  for (const r of await ok(await other.api.get(`/api/catalog?q=${c.salt}`))) noPrices(r);
  const approved = await rowsOf(c.salt, 'approved');
  expect(approved).toHaveLength(2);
  for (const r of approved) { expect(r.mrp).toBe(28); noPrices(r); }
});

test('GCAT-22 adding a maker barcode on edit is not sent for review (gap check)', async () => {
  const { shop } = await kirana('GE2E Cat', ['sugar']);
  const code = ean(); // the plan's spare 8901000000071
  const saved = await ok(await changeProduct(shop.api, shop.p.sugar, { barcodes: [code] }));
  expect(saved.barcodes).toEqual([code]);
  // Per spec only new products are suggested; log a gap if the business wants edits suggested too.
  expect(await rowsOf(code, 'waiting', shop)).toHaveLength(0);
});
