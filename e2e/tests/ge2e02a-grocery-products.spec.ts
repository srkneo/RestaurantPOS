import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { groceryShop, changeProduct, scan, qtyOf, VALID_FREE, type Product, type Shop } from './support/grocery';

// GE2E02 (Mahesh, 15 Dec 2026): grocery test plan section 2 (GPRD-01 to GPRD-13; GPRD-14 to GPRD-26 in ge2e02b).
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
  await expect(page.getByText(`${name} saved.`)).toBeVisible({ timeout: 10_000 });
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
const allProducts = async (api: APIRequestContext): Promise<Product[]> => ok(await api.get('/api/retail/products?all=true'));
async function productNamed(api: APIRequestContext, name: string): Promise<Product> {
  const found = (await allProducts(api)).find((p) => p.name === name);
  expect(found, `product ${name}`).toBeTruthy();
  return found!;
}
// The list row of a product (by its id, so "Biscuits 250 g" never matches "Biscuits 250 g promo").
const rowOf = async (page: Page, api: APIRequestContext, name: string) => page.getByTestId(`retail-product-${(await productNamed(api, name)).id}`);
// Records every product POST or PUT the page sends.
function writesOf(page: Page) {
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/api/retail/products')) sent.push(`${r.method()} ${r.url()}`); });
  return sent;
}

test('GPRD-01 empty product list, opened from the menu', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await signIn(page, shop.email, OWNER_PASSWORD);
  await viaMenu(page);
  await expect(page.getByRole('heading', { name: 'Grocery products', level: 1 })).toBeVisible();
  await expect(searchBox(page)).toHaveAttribute('placeholder', 'Search by name, short code or barcode');
  await expect(page.getByRole('button', { name: 'Find', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add product' })).toBeVisible();
  await expect(page.getByText('No products yet. Add the first one, or scan its barcode in the form.')).toBeVisible();
});

test('GPRD-02 add a product with all fields', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  await addOnScreen(page, { name: 'Salt 1 kg', local: 'મીઠું', hsn: '2501', gst: '5%', mrp: 28, price: 25, cost: 22, unit: 'Pack', codes: '8901000000019\n', onSale: true });
  const row = await rowOf(page, shop.api, 'Salt 1 kg');
  for (const text of ['Salt 1 kg', 'મીઠું', '8901000000019', '₹28.00', '₹25.00 / Pack', 'Customer saves ₹3.00', '5% · HSN 2501', 'On sale']) await expect(row).toContainText(text);
  const salt = await productNamed(shop.api, 'Salt 1 kg');
  expect(salt).toMatchObject({ localName: 'મીઠું', costPrice: 22, unit: 'pack', isActive: true, barcodes: ['8901000000019'] });
});

test('GPRD-03 form defaults and hints', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  await page.getByRole('button', { name: 'Add product' }).click();
  const d = dialog(page);
  await expect(d.getByRole('heading', { name: 'Add product' })).toBeVisible();
  await expect(d.getByLabel('GST rate (included in price)')).toHaveValue('5');
  await expect(d.getByLabel('Sold by', { exact: true })).toHaveValue('piece');
  await expect(d.getByLabel('On sale', { exact: true })).toBeChecked();
  for (const hint of ['Type it at the counter for loose items.', 'Never more than the MRP.', 'Only owners and managers see this.',
    'Scan each barcode here. The scanner starts a new line by itself.']) await expect(d.getByText(hint, { exact: true })).toBeVisible();
  await expect(d.locator('#rp-gst option')).toHaveText(['0%', '0.25%', '1.5%', '3%', '5%', '12%', '18%', '28%', '40%']);
  await expect(d.locator('#rp-unit option')).toHaveText(['Piece', 'Kg', 'Litre', 'Pack']);
});

test('GPRD-04 product with two barcodes', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  // Each scan ends with Enter, so the second code starts a new line.
  await addOnScreen(page, { name: 'Biscuits 250 g', codes: '8901000000033\n8901000000040\n', mrp: 30, price: 30, gst: '18%', hsn: '1905', unit: 'Pack' });
  const row = await rowOf(page, shop.api, 'Biscuits 250 g');
  await expect(row).toContainText('8901000000033 +1 more');
  await expect(row).toContainText('18% · HSN 1905');
  await expect(row).not.toContainText('Customer saves');
  expect((await productNamed(shop.api, 'Biscuits 250 g')).barcodes).toEqual(['8901000000033', '8901000000040']);
});

test('GPRD-05 loose product sold by kg with a short code', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  await addOnScreen(page, { name: 'Sugar loose', short: 'sug1', hsn: '1701', gst: '5%', mrp: 44, price: 44, unit: 'Kg' });
  const row = await rowOf(page, shop.api, 'Sugar loose');
  await expect(row.locator('td').nth(1)).toHaveText('SUG1');
  await expect(row).toContainText('₹44.00 / Kg');
  await expect(row).not.toContainText('Customer saves');
  expect(await productNamed(shop.api, 'Sugar loose')).toMatchObject({ shortCode: 'SUG1', unit: 'kg', barcodes: [] });
});

test('GPRD-06 add the rest of the test products, list sorted by name', async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await groceryShop('GE2E Prd', { products: ['salt', 'biscuits', 'sugar'], store: false });
  await openProducts(page, shop.email);
  await addOnScreen(page, { name: 'Butter 100 g', codes: '8901000000026', mrp: 58, price: 56, gst: '12%', hsn: '0405', unit: 'Piece' });
  await addOnScreen(page, { name: 'Detergent 1 kg', codes: '8901000000057', mrp: 140, price: 130, gst: '18%', hsn: '3402', unit: 'Pack' });
  await addOnScreen(page, { name: 'Rice 5 kg', codes: '8901000000064', mrp: 450, price: 420, gst: '5%', hsn: '1006', unit: 'Pack' });
  await expect(await rowOf(page, shop.api, 'Butter 100 g')).toContainText('Customer saves ₹2.00');
  await expect(await rowOf(page, shop.api, 'Detergent 1 kg')).toContainText('Customer saves ₹10.00');
  const rice = await rowOf(page, shop.api, 'Rice 5 kg');
  await expect(rice).toContainText('₹420.00 / Pack');
  await expect(rice).toContainText('Customer saves ₹30.00');
  await expect(rows(page).locator('td:first-child')).toHaveText(['Biscuits 250 g', 'Butter 100 g', 'Detergent 1 kg', 'Rice 5 kg', 'Salt 1 kg', 'Sugar loose']);
});

test.describe('search (read-only shop)', () => {
  let shop: Shop;
  test.beforeAll(async () => {
    shop = await groceryShop('GE2E Prd');
    await ok(await changeProduct(shop.api, shop.p.salt, { localName: 'મીઠું' }));
  });

  test('GPRD-07 search by name, local name, short code and barcode', async ({ page }) => {
    await openProducts(page, shop.email);
    const find = async (text: string, how: 'click' | 'enter', name: string) => {
      await searchBox(page).fill(text);
      if (how === 'click') await page.getByRole('button', { name: 'Find', exact: true }).click();
      else await searchBox(page).press('Enter');
      await expect(rows(page)).toHaveCount(1);
      await expect(rows(page).first()).toContainText(name);
    };
    await find('salt', 'click', 'Salt 1 kg');
    await find('SALT', 'click', 'Salt 1 kg');
    await find('મીઠું', 'click', 'Salt 1 kg');
    await find('sug1', 'enter', 'Sugar loose');
    // A scanner types the second barcode of Biscuits and presses Enter.
    await find('8901000000040', 'enter', 'Biscuits 250 g');
  });

  test('GPRD-08 search with no match (neg)', async ({ page }) => {
    await openProducts(page, shop.email);
    await searchBox(page).fill(VALID_FREE);
    await searchBox(page).press('Enter');
    await expect(page.getByText(`No product matches ${VALID_FREE}.`)).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await searchBox(page).fill('xyz');
    await page.getByRole('button', { name: 'Find', exact: true }).click();
    await expect(page.getByText('No product matches xyz.')).toBeVisible();
    await searchBox(page).fill('');
    await page.getByRole('button', { name: 'Find', exact: true }).click();
    await expect(rows(page)).toHaveCount(6);
  });
});

test('GPRD-09 edit a product', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { store: false });
  await ok(await changeProduct(shop.api, shop.p.salt, { localName: 'મીઠું', costPrice: 22 }));
  await openProducts(page, shop.email);
  await (await rowOf(page, shop.api, 'Salt 1 kg')).getByRole('button', { name: 'Edit' }).click();
  const d = dialog(page);
  await expect(d.getByRole('heading', { name: 'Edit Salt 1 kg' })).toBeVisible();
  const values: Array<[string, string]> = [['Product name', 'Salt 1 kg'], ['Name in Gujarati or Hindi', 'મીઠું'], ['HSN code', '2501'],
    ['GST rate (included in price)', '5'], ['MRP (₹)', '28'], ['Selling price (₹)', '25'], ['Cost price (₹)', '22'], ['Sold by', 'pack'],
    ['Barcodes (one per line)', '8901000000019']];
  for (const [label, value] of values) await expect(d.getByLabel(label, { exact: true })).toHaveValue(value);
  // RTL05c: the maker's barcode lookup is only in the add form.
  await expect(d.getByLabel("Scan the maker's barcode")).toHaveCount(0);
  await fillForm(page, { price: 26 });
  await save(page);
  await saved(page, 'Salt 1 kg');
  const row = await rowOf(page, shop.api, 'Salt 1 kg');
  await expect(row).toContainText('₹26.00 / Pack');
  await expect(row).toContainText('Customer saves ₹2.00');
});

test('GPRD-10 replace barcodes on edit, the freed code can be reused', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { store: false });
  await openProducts(page, shop.email);
  await (await rowOf(page, shop.api, 'Biscuits 250 g')).getByRole('button', { name: 'Edit' }).click();
  await expect(dialog(page).getByLabel('Barcodes (one per line)')).toHaveValue('8901000000033\n8901000000040');
  await fillForm(page, { codes: '8901000000033' });
  await save(page);
  await saved(page, 'Biscuits 250 g');
  await expect((await rowOf(page, shop.api, 'Biscuits 250 g')).locator('td').nth(1)).toHaveText('8901000000033');
  await searchBox(page).fill('8901000000040');
  await searchBox(page).press('Enter');
  await expect(page.getByText('No product matches 8901000000040.')).toBeVisible();
  await addOnScreen(page, { name: 'Biscuits 250 g promo', mrp: 30, price: 28, codes: '8901000000040' });
  expect((await productNamed(shop.api, 'Biscuits 250 g promo')).barcodes).toEqual(['8901000000040']);
});

test('GPRD-11 switch a product off and on', async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await groceryShop('GE2E Prd', { store: false });
  const onSale = async (value: boolean) => {
    await page.goto('/retail/products');
    await (await rowOf(page, shop.api, 'Detergent 1 kg')).getByRole('button', { name: 'Edit' }).click();
    await fillForm(page, { onSale: value });
    await save(page);
    await saved(page, 'Detergent 1 kg');
    await expect((await rowOf(page, shop.api, 'Detergent 1 kg')).locator('.pos-status')).toHaveText(value ? 'On sale' : 'Not on sale');
  };
  await openProducts(page, shop.email);
  await onSale(false);
  // At the grocery counter the switched-off product is not found.
  await page.goto('/retail/billing');
  await scan(page, '8901000000057');
  await expect(page.getByText('Nothing found for 8901000000057.')).toBeVisible();
  await expect(qtyOf(page, 'Detergent 1 kg')).toHaveCount(0);
  await onSale(true);
  await page.goto('/retail/billing');
  await scan(page, '8901000000057');
  await expect(qtyOf(page, 'Detergent 1 kg')).toBeVisible();
});

test('GPRD-12 price boxes checked on screen (neg)', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  const writes = writesOf(page);
  await page.getByRole('button', { name: 'Add product' }).click();
  await fillForm(page, { name: 'Test item' });
  await refused(page, { mrp: 55, price: 58 }, 'The selling price cannot be more than the MRP.');
  const numbersOnly = 'Enter the MRP and selling price, using numbers only in the price boxes.';
  await refused(page, { mrp: '', price: 50 }, numbersOnly);
  await refused(page, { mrp: 'fifty', price: 50 }, numbersOnly);
  await refused(page, { mrp: 55, price: '' }, numbersOnly);
  await refused(page, { mrp: 55, price: 50, cost: 'abc' }, numbersOnly);
  expect(writes).toEqual([]);
  expect(await allProducts(shop.api)).toEqual([]);
});

test('GPRD-13 price rules checked by the server (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Prd', { products: [], store: false });
  await openProducts(page, shop.email);
  await page.getByRole('button', { name: 'Add product' }).click();
  await fillForm(page, { name: 'Test item' });
  await refused(page, { mrp: 0, price: 0 }, 'Enter the MRP (more than 0).');
  await refused(page, { mrp: -5, price: -10 }, 'Enter the MRP (more than 0).');
  await refused(page, { mrp: 50, price: 0 }, 'Enter the selling price (more than 0).');
  await refused(page, { mrp: 50, price: 45, cost: -1 }, 'The cost price cannot be below 0.');
  // GAP03b (Mahesh, 15 Dec 2026): above the upper limit of Rs 10,00,000 the message names the limit.
  await refused(page, { mrp: 1000001, price: 100, cost: '' }, 'The MRP can be at most ₹10,00,000.');
  expect(await allProducts(shop.api)).toEqual([]);
});
