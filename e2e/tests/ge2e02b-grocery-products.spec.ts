import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused, newBusiness } from './support/biz';
import { groceryShop, changeProduct, addProduct, openCounter, scan, qtyOf, staffOf, BAD_CHECK, type Product } from './support/grocery';

// GE2E02 (Mahesh, 15 Dec 2026): grocery test plan section 2 (GPRD-14 to GPRD-26; GPRD-01 to GPRD-13 in ge2e02a).
// Screen: Products & stock > Grocery products (/retail/products, RTL02 + RTL05c). Server rules: RTL01.

type Form = { name?: string; local?: string; short?: string; hsn?: string; gst?: string; mrp?: string | number; price?: string | number;
  cost?: string | number; unit?: string; codes?: string; onSale?: boolean };

const dialog = (page: Page) => page.getByRole('dialog');
const searchBox = (page: Page) => page.getByRole('searchbox', { name: 'Search by name, short code or barcode' });
const rows = (page: Page) => page.locator('tbody tr');

async function openProducts(page: Page, email: string, password = OWNER_PASSWORD) {
  await signIn(page, email, password);
  await page.goto('/retail/products');
  await expect(page.getByRole('heading', { name: 'Grocery products', level: 1 })).toBeVisible({ timeout: 10_000 });
}
// Products & stock > Grocery products.
async function viaMenu(page: Page) {
  await page.getByRole('button', { name: 'Products & stock' }).click();
  await page.getByRole('link', { name: 'Grocery products', exact: true }).click();
  await expect(page).toHaveURL(/\/retail\/products$/);
}
// Opens every menu group in turn and checks that none offers Grocery products.
async function expectNoMenuEntry(page: Page) {
  const toggles = page.locator('button.pos-nav-toggle');
  for (let i = 0; i < await toggles.count(); i++) {
    await toggles.nth(i).click();
    await expect(page.getByRole('link', { name: 'Grocery products', exact: true })).toHaveCount(0);
  }
  await expect(page.locator('a[href="/retail/products"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
}

async function fillForm(page: Page, f: Form) {
  const d = dialog(page);
  const box = async (label: string, value?: string | number) => { if (value !== undefined) await d.getByLabel(label, { exact: true }).fill(String(value)); };
  await box('Product name', f.name);
  await box('Name in Gujarati or Hindi', f.local);
  await box('Short code', f.short);
  await box('HSN code', f.hsn);
  if (f.gst) await d.getByLabel('GST rate (included in price)').selectOption({ label: f.gst });
  await box('MRP (₹)', f.mrp);
  await box('Selling price (₹)', f.price);
  await box('Cost price (₹)', f.cost);
  if (f.unit) await d.getByLabel('Sold by', { exact: true }).selectOption({ label: f.unit });
  await box('Barcodes (one per line)', f.codes);
  if (f.onSale !== undefined) await d.getByLabel('On sale', { exact: true }).setChecked(f.onSale);
}
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Save product' }).click();
async function saved(page: Page, name: string) {
  await expect(page.getByText(`${name} saved.`).last()).toBeVisible({ timeout: 10_000 });
  await expect(dialog(page)).toBeHidden();
}
async function addOnScreen(page: Page, f: Form) {
  await page.getByRole('button', { name: 'Add product' }).click();
  await fillForm(page, f);
  await save(page);
  await saved(page, f.name!);
}
// The refusal shown in the open dialog after Save product.
async function refused(page: Page, f: Form, message: string) {
  await fillForm(page, f);
  await save(page);
  await expect(dialog(page).getByRole('alert')).toHaveText(message);
  await expect(dialog(page)).toBeVisible();
}
// Types into a box like a paste (the box's maxlength applies).
async function paste(page: Page, label: string, text: string) {
  const input = dialog(page).getByLabel(label, { exact: true });
  await input.fill('');
  await input.focus();
  await page.keyboard.insertText(text);
}
const allProducts = async (api: APIRequestContext): Promise<Product[]> => ok(await api.get('/api/retail/products?all=true'));
async function productNamed(api: APIRequestContext, name: string): Promise<Product> {
  const found = (await allProducts(api)).find((p) => p.name === name);
  expect(found, `product ${name}`).toBeTruthy();
  return found!;
}
// The list row of a product (by its id, so "Biscuits 250 g" never matches "Biscuits 250 g promo").
const rowOf = async (page: Page, api: APIRequestContext, name: string) => page.getByTestId(`retail-product-${(await productNamed(api, name)).id}`);

test('GPRD-14 price boundaries save, MRP rounded to 2 places half up', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  await addOnScreen(page, { name: 'Edge item', mrp: 50, price: 50, cost: 0 });
  const row = await rowOf(page, shop.api, 'Edge item');
  await expect(row).not.toContainText('Customer saves');
  expect((await productNamed(shop.api, 'Edge item')).costPrice).toBe(0);
  const edit = async (f: Form) => {
    await row.getByRole('button', { name: 'Edit' }).click();
    await fillForm(page, f);
    await save(page);
    await saved(page, 'Edge item');
  };
  await edit({ mrp: 1000000, price: 999999.99 });
  await expect(row).toContainText('₹1000000.00');
  await expect(row).toContainText('₹999999.99 / Piece');
  // GAP03b (Mahesh, 15 Dec 2026): half a paisa rounds up, as on a printed MRP.
  await edit({ mrp: 28.125, price: 25 });
  await expect(row.locator('td').nth(2)).toHaveText('₹28.13');
  expect((await productNamed(shop.api, 'Edge item')).mrp).toBe(28.13);
});

test('GPRD-15 name checks (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  await page.getByRole('button', { name: 'Add product' }).click();
  await refused(page, { name: '', mrp: 50, price: 45 }, 'Enter the product name.');
  await refused(page, { name: '   ' }, 'Enter the product name.');
  expect(await allProducts(shop.api)).toEqual([]);
  // A pasted 250-character text stops at 200 characters in both name boxes.
  for (const label of ['Product name', 'Name in Gujarati or Hindi']) {
    await paste(page, label, 'n'.repeat(250));
    await expect(dialog(page).getByLabel(label, { exact: true })).toHaveValue('n'.repeat(200));
  }
});

test('GPRD-16 HSN code checks (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  await page.getByRole('button', { name: 'Add product' }).click();
  await paste(page, 'HSN code', '123456789');
  await expect(dialog(page).getByLabel('HSN code', { exact: true })).toHaveValue('12345678');
  await fillForm(page, { name: 'Test item', mrp: 50, price: 45 });
  for (const hsn of ['17', '17011', '17A1']) await refused(page, { hsn }, 'The HSN code must be 4, 6 or 8 digits.');
  expect(await allProducts(shop.api)).toEqual([]);
  await fillForm(page, { hsn: '1701' });
  await save(page);
  await saved(page, 'Test item');
  for (const hsn of ['170199', '17019910']) {
    const added = await addProduct(shop.api, { name: `HSN ${hsn}`, hsn, gstRate: 5, mrp: 50, sellingPrice: 45 });
    expect(added.hsn).toBe(hsn);
  }
});

test('GPRD-17 short code checks (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: ['sugar'], store: false });
  await openProducts(page, shop.email);
  await page.getByRole('button', { name: 'Add product' }).click();
  await fillForm(page, { name: 'Sugar 1 kg pack', mrp: 50, price: 45 });
  for (const short of ['SUG 1', 'SUG@1']) await refused(page, { short }, 'The short code can be at most 20 letters, digits or dashes.');
  await paste(page, 'Short code', 'ABCDEFGHIJKLMNOPQRSTUVWXY');
  await expect(dialog(page).getByLabel('Short code', { exact: true })).toHaveValue('ABCDEFGHIJKLMNOPQRST');
  await refused(page, { short: 'SUG1' }, 'Short code SUG1 is already used by another product.');
  expect((await allProducts(shop.api)).map((p) => p.name)).toEqual(['Sugar loose']);
});

test('GPRD-18 barcode format checks (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  await page.getByRole('button', { name: 'Add product' }).click();
  await fillForm(page, { name: 'Code item', mrp: 50, price: 45 });
  const long = `${'X1'.repeat(16)}Z`; // 33 characters
  await refused(page, { codes: 'ab' }, 'Barcode AB must be 3 to 32 letters, digits or dashes.');
  await refused(page, { codes: 'AB CD' }, 'Barcode AB CD must be 3 to 32 letters, digits or dashes.');
  await refused(page, { codes: long }, `Barcode ${long} must be 3 to 32 letters, digits or dashes.`);
  await refused(page, { codes: BAD_CHECK }, `Barcode ${BAD_CHECK} is not a valid EAN-13 code. Check the last digit.`);
  const own = (n: number) => Array.from({ length: n }, (_, i) => `OWN-${i + 1}`).join('\n');
  await refused(page, { codes: own(11) }, 'A product can have at most 10 barcodes.');
  expect(await allProducts(shop.api)).toEqual([]);
  // Ten codes save.
  await fillForm(page, { codes: own(10) });
  await save(page);
  await saved(page, 'Code item');
  expect((await productNamed(shop.api, 'Code item')).barcodes).toHaveLength(10);
});

test('GPRD-19 barcode already on another product, also a switched-off one (neg)', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { store: false });
  await ok(await changeProduct(shop.api, shop.p.detergent, { isActive: false }));
  await openProducts(page, shop.email);
  await page.getByRole('button', { name: 'Add product' }).click();
  await refused(page, { name: 'Biscuits copy', mrp: 30, price: 28, codes: '8901000000033' }, 'Barcode 8901000000033 is already on Biscuits 250 g.');
  await refused(page, { name: 'Detergent copy', mrp: 140, price: 130, codes: '8901000000057' }, 'Barcode 8901000000057 is already on Detergent 1 kg.');
  expect(await allProducts(shop.api)).toHaveLength(6);
});

test('GPRD-20 barcode box tidies the list', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  await addOnScreen(page, { name: 'Tidy item', mrp: 20, price: 18, codes: ' own-9 , OWN-9\n\nx12' });
  expect((await productNamed(shop.api, 'Tidy item')).barcodes).toEqual(['OWN-9', 'X12']);
  await (await rowOf(page, shop.api, 'Tidy item')).getByRole('button', { name: 'Edit' }).click();
  await expect(dialog(page).getByLabel('Barcodes (one per line)')).toHaveValue('OWN-9\nX12');
  // The screen drops repeats; the server's own check is reached through the API only.
  await expectRefused(await shop.api.post('/api/retail/products', { data: { name: 'Twice', gstRate: 5, mrp: 20, sellingPrice: 18, barcodes: ['OWN-7', 'own-7'] } }),
    400, 'The same barcode is in the list twice.');
});

test('GPRD-21 another business sees nothing and may use the same maker barcode', { tag: '@grocery-smoke' }, async ({ page }) => {
  test.setTimeout(120_000);
  const kirana = await groceryShop('GE2E Prd', { store: false });
  const other = await groceryShop('GE2E Prd Other', { products: [], store: false });
  await openProducts(page, other.email);
  await expect(page.getByText('No products yet. Add the first one, or scan its barcode in the form.')).toBeVisible();
  for (const text of ['8901000000019', 'salt']) {
    await searchBox(page).fill(text);
    await searchBox(page).press('Enter');
    await expect(page.getByText(`No product matches ${text}.`)).toBeVisible();
  }
  await addOnScreen(page, { name: 'Biscuits 250g', codes: '8901000000033', mrp: 30, price: 29 });
  expect((await productNamed(other.api, 'Biscuits 250g')).barcodes).toEqual(['8901000000033']);
  expect((await other.api.get(`/api/retail/products/${kirana.p.biscuits.id}`)).status()).toBe(404);
  expect((await ok(await kirana.api.get(`/api/retail/products/${kirana.p.biscuits.id}`))).sellingPrice).toBe(30);
});

test('GPRD-22 manager can keep products and sees the cost price', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { store: false });
  await ok(await changeProduct(shop.api, shop.p.butter, { costPrice: 48 }));
  const manager = await staffOf(shop, 'manager');
  await signIn(page, manager.email, manager.password);
  await viaMenu(page);
  await (await rowOf(page, shop.api, 'Butter 100 g')).getByRole('button', { name: 'Edit' }).click();
  await expect(dialog(page).getByLabel('Cost price (₹)', { exact: true })).toHaveValue('48');
  await fillForm(page, { price: 55 });
  await save(page);
  await saved(page, 'Butter 100 g');
  await addOnScreen(page, { name: 'Tea 250 g', mrp: 120, price: 115 });
  expect((await productNamed(shop.api, 'Butter 100 g')).sellingPrice).toBe(55);
  await productNamed(shop.api, 'Tea 250 g');
});

test('GPRD-23 cashier cannot open or change products, never sees the cost price (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { store: false });
  await ok(await changeProduct(shop.api, shop.p.salt, { costPrice: 20 }));
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  await expectNoMenuEntry(page);
  // The counter finds Salt 1 kg by its barcode.
  await scan(page, '8901000000019');
  await expect(qtyOf(page, 'Salt 1 kg')).toBeVisible();
  // Typed address: not allowed for the role.
  await page.goto('/retail/products');
  await expect(page.getByText('You do not have access to this page.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add product' })).toHaveCount(0);
  // API: no cost price for a cashier, and no adding or changing.
  const api = await apiAs(cashier.email, cashier.password);
  const listed: Product[] = await ok(await api.get('/api/retail/products?q=salt'));
  expect(listed[0].costPrice).toBeNull();
  expect((await ok(await api.get('/api/retail/products/code/8901000000019'))).costPrice).toBeNull();
  expect((await ok(await api.get(`/api/retail/products/${shop.p.salt.id}`))).costPrice).toBeNull();
  await expectRefused(await api.post('/api/retail/products', { data: { name: 'Cashier item', gstRate: 5, mrp: 20, sellingPrice: 18 } }), 403);
  await expectRefused(await api.put(`/api/retail/products/${shop.p.salt.id}`, { data: { ...shop.p.salt, sellingPrice: 20 } }), 403);
  expect((await ok(await shop.api.get(`/api/retail/products/${shop.p.salt.id}`))).sellingPrice).toBe(25);
});

test('GPRD-24 business without grocery billing (neg)', async ({ page }) => {
  const restaurant = await newBusiness('GE2E Prd Rest', { type: 'restaurant' });
  await signIn(page, restaurant.email, OWNER_PASSWORD);
  await expectNoMenuEntry(page);
  await page.goto('/retail/products');
  // The plan allows either the message or the page not being offered at all; the product list never shows.
  await expect(page.getByRole('alert').or(page.getByText('Grocery billing is not switched on for this business.')).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add product' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Grocery products', level: 1 })).toHaveCount(0);
  const res = await restaurant.api.get('/api/retail/products');
  expect(res.status()).toBe(403);
  expect((await res.json()).capability).toBe('retail');
});

test('GPRD-25 load failure shows an error with retry', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { store: false });
  const list = /\/api\/retail\/products(\?.*)?$/;
  await page.route(list, (route) => route.abort());
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/products');
  const error = page.getByRole('alert').filter({ hasText: 'Something went wrong. Please try again.' });
  await expect(error).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Add product' })).toHaveCount(0);
  await page.unroute(list);
  await error.getByRole('button', { name: 'Try again' }).click();
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByRole('button', { name: 'Add product' })).toBeVisible();
});

// Gap check (Appendix A): the server sends 50 products a page and the screen has no paging. Whether the screen should
// page or list everything is still open, so this test checks only what holds either way: the list starts with the
// first 50 by name, A to Z, and a search finds a product past the first 50.
test('GPRD-26 more than 50 products (gap check)', async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  for (let i = 1; i <= 51; i++) {
    await addProduct(shop.api, { name: `Item ${String(i).padStart(2, '0')}`, gstRate: 5, mrp: 20, sellingPrice: 18 });
  }
  await openProducts(page, shop.email);
  const names = rows(page).locator('td:first-child');
  await expect(names.first()).toHaveText('Item 01');
  await expect(names.nth(49)).toHaveText('Item 50');
  await searchBox(page).fill('Item 51');
  await searchBox(page).press('Enter');
  await expect(rows(page)).toHaveCount(1);
  await expect(names.first()).toHaveText('Item 51');
});
