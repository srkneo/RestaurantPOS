import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { OWNER_PASSWORD, ok, signIn } from './support/pos';
import { apiAs, expectRefused, newBusiness } from './support/biz';
import { addPurchase, changeProduct, groceryShop, stockOf, staffOf, type Product } from './support/grocery';

// GE2E09 (Mahesh, 15 Dec 2026): grocery test plan section 9 (GPUR-01 to GPUR-25).
// Supplier bills: Products & stock > Supplier bills (/retail/purchases), owner and manager only (RTL07b server, RTL07d screen).
// Each test makes its own grocery shop; groceryShop({ stock: true }) is the plan's "GPUR-01 saved" state (bill ST/1001).

const SHREE = 'Shree Traders';
const DUPLICATE = "This supplier's bill is already entered. Open it from the purchase list.";
const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const scanBox = (page: Page) => page.getByLabel('Scan or type a product');
const lineRow = (page: Page, p: Product) => page.getByTestId(`retail-purchase-line-${p.id}`);
// P7-04b: Batch no. and Expiry come before Amount, so Amount is the 7th cell.
const amountOf = (page: Page, p: Product) => lineRow(page, p).locator('td').nth(6);
const billTotal = (page: Page) => page.getByTestId('retail-purchase-total');
const errorLine = (page: Page) => page.getByRole('alert');
const listRows = (page: Page) => page.locator('tbody tr');
const saveBill = (page: Page) => page.getByRole('button', { name: 'Save bill' }).click();

// A date as the browser's date box and the list show it (the screen uses the device clock).
const browserDay = (page: Page, days: number) => page.evaluate((d) => {
  const t = new Date(Date.now() + d * 86400000);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}, days);
const shownDate = (page: Page, ymd: string) =>
  page.evaluate((d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { dateStyle: 'medium' }), ymd);
const utcDay = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

async function openPurchases(page: Page, email: string, password = OWNER_PASSWORD) {
  await signIn(page, email, password);
  await page.goto('/retail/purchases');
  await expect(page.getByRole('button', { name: 'Enter supplier bill' })).toBeVisible({ timeout: 10_000 });
}
async function newBill(page: Page, supplier?: string, billNo?: string) {
  await page.getByRole('button', { name: 'Enter supplier bill' }).click();
  await expect(page.getByRole('heading', { name: 'New supplier bill' })).toBeVisible();
  if (supplier !== undefined) await page.getByLabel('Supplier', { exact: true }).fill(supplier);
  if (billNo !== undefined) await page.getByLabel('Bill number', { exact: true }).fill(billNo);
}
// A scanner types the code and presses Enter; a name or short code is typed and Add pressed (same form).
async function add(page: Page, code: string, viaButton = false) {
  await scanBox(page).fill(code);
  if (viaButton) await page.getByRole('button', { name: 'Add', exact: true }).click();
  else await scanBox(page).press('Enter');
}
async function setLine(page: Page, p: Product, v: { qty?: string; cost?: string; mrp?: string }) {
  if (v.qty !== undefined) await page.getByLabel(`Quantity of ${p.name}`).fill(v.qty);
  if (v.cost !== undefined) await page.getByLabel(`Cost price of ${p.name}`).fill(v.cost);
  if (v.mrp !== undefined) await page.getByLabel(`MRP of ${p.name}`).fill(v.mrp);
}
async function expectError(page: Page, text: string) {
  await saveBill(page);
  await expect(errorLine(page)).toHaveText(text);
}
const product = async (api: APIRequestContext, p: Product) => ok(await api.get(`/api/retail/products/${p.id}`));
const purchases = async (api: APIRequestContext, q = '') => ok(await api.get(`/api/retail/purchases${q ? `?q=${encodeURIComponent(q)}` : ''}`)) as Promise<Array<{ supplier: string; billNo: string }>>;
const moves = async (api: APIRequestContext, p: Product) => ok(await api.get(`/api/retail/stock/${p.id}/moves`)) as Promise<Array<{ kind: string }>>;

test('GPUR-01 enter the opening supplier bill by scanning', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  const { salt, butter, detergent, rice } = shop.p;
  await signIn(page, shop.email, OWNER_PASSWORD);
  await mainNav(page).getByRole('button', { name: 'Products & stock', exact: true }).click();
  await mainNav(page).getByRole('link', { name: 'Supplier bills', exact: true }).click();
  await expect(page.getByText('No supplier bills yet. Enter one when goods arrive.')).toBeVisible();

  await newBill(page);
  await expect(page.getByLabel('Bill date')).toHaveValue(await browserDay(page, 0));
  await expect(page.getByLabel('Note', { exact: true })).toBeVisible();
  await expect(scanBox(page)).toBeFocused();
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
  await expect(page.getByText('Barcode, short code or name. Each product goes on the bill once.')).toBeVisible();
  const yesterday = await browserDay(page, -1);
  await page.getByLabel('Supplier', { exact: true }).fill(SHREE);
  await page.getByLabel('Bill number', { exact: true }).fill('ST/1001');
  await page.getByLabel('Bill date').fill(yesterday);
  await page.getByLabel('Note', { exact: true }).fill('Opening stock');

  // Step 4: one line, quantity 1, no cost yet, MRP filled in, no amount; the cursor is back in the scan box.
  await add(page, '8901000000019');
  await expect(lineRow(page, salt)).toContainText('Salt 1 kg');
  await expect(lineRow(page, salt)).toContainText('Pack');
  await expect(page.getByLabel('Quantity of Salt 1 kg')).toHaveValue('1');
  await expect(page.getByLabel('Cost price of Salt 1 kg')).toHaveValue('');
  await expect(page.getByLabel('MRP of Salt 1 kg')).toHaveValue('28');
  await expect(amountOf(page, salt)).toHaveText('');
  await expect(scanBox(page)).toBeFocused();
  await setLine(page, salt, { qty: '50', cost: '20' });
  await expect(amountOf(page, salt)).toHaveText('₹1000.00');
  await expect(billTotal(page)).toHaveText('Bill total: ₹1000.00');

  for (const [code, p, qty, cost] of [['8901000000026', butter, '24', '48'], ['8901000000057', detergent, '10', '110'], ['8901000000064', rice, '5', '380']] as const) {
    await add(page, code);
    await setLine(page, p, { qty, cost });
  }
  await expect(amountOf(page, butter)).toHaveText('₹1152.00');
  await expect(amountOf(page, detergent)).toHaveText('₹1100.00');
  await expect(amountOf(page, rice)).toHaveText('₹1900.00');
  await expect(page.getByLabel('MRP of Butter 100 g')).toHaveValue('58');
  await expect(page.getByLabel('MRP of Detergent 1 kg')).toHaveValue('140');
  await expect(page.getByLabel('MRP of Rice 5 kg')).toHaveValue('450');
  await expect(billTotal(page)).toHaveText('Bill total: ₹5152.00');

  await saveBill(page);
  await expect(page.getByText('Bill ST/1001 from Shree Traders saved: ₹5152.00.')).toBeVisible();
  await expect(listRows(page)).toHaveCount(1);
  const cells = listRows(page).first().locator('td');
  await expect(cells.nth(0)).toHaveText(await shownDate(page, yesterday));
  await expect(cells.nth(1)).toHaveText(SHREE);
  await expect(cells.nth(2)).toHaveText('ST/1001');
  await expect(cells.nth(3)).toHaveText('4');
  await expect(cells.nth(4)).toHaveText('₹5152.00');
  for (const [p, qty, cost] of [[salt, 50, 20], [butter, 24, 48], [detergent, 10, 110], [rice, 5, 380]] as const) {
    expect(await stockOf(shop.api, p)).toBe(qty);
    expect((await product(shop.api, p)).costPrice).toBe(cost);
    expect((await moves(shop.api, p))[0].kind).toBe('purchase');
  }
});

test('GPUR-02 bill total as you type, nothing saved before Save bill', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  const { salt, butter } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page);
  await add(page, '8901000000019');
  await setLine(page, salt, { qty: '50', cost: '20' });
  await expect(amountOf(page, salt)).toHaveText('₹1000.00');
  await expect(billTotal(page)).toHaveText('Bill total: ₹1000.00');
  await setLine(page, salt, { qty: '5' });
  await expect(amountOf(page, salt)).toHaveText('₹100.00');
  await expect(billTotal(page)).toHaveText('Bill total: ₹100.00');
  // A line with a wrong number is left out of the total.
  await setLine(page, salt, { cost: 'abc' });
  await expect(amountOf(page, salt)).toHaveText('');
  await expect(billTotal(page)).toHaveText('Bill total: ₹0.00');
  await setLine(page, salt, { cost: '20.50', qty: '3' });
  await expect(amountOf(page, salt)).toHaveText('₹61.50');
  await add(page, 'butter', true);
  await setLine(page, butter, { qty: '2', cost: '48' });
  await expect(amountOf(page, butter)).toHaveText('₹96.00');
  await expect(billTotal(page)).toHaveText('Bill total: ₹157.50');
  expect(await purchases(shop.api)).toHaveLength(0);
  expect(await stockOf(shop.api, salt)).toBe(0);
});

test('GPUR-03 add by short code and by name, pick from several', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  await openPurchases(page, shop.email);
  await newBill(page);
  await add(page, 'DET1', true);
  await expect(lineRow(page, shop.p.detergent)).toBeVisible();
  await add(page, 'butter', true);
  await expect(lineRow(page, shop.p.butter)).toBeVisible();
  await add(page, '1 kg', true);
  await expect(lineRow(page, shop.p.salt)).toHaveCount(0);
  const pick = page.locator('[aria-label="Pick the product"]');
  await expect(pick.getByRole('button', { name: 'Salt 1 kg', exact: true })).toBeVisible();
  await expect(pick.getByRole('button', { name: 'Detergent 1 kg', exact: true })).toBeVisible();
  await pick.getByRole('button', { name: 'Salt 1 kg', exact: true }).click();
  await expect(lineRow(page, shop.p.salt)).toBeVisible();
  await expect(pick).toHaveCount(0);
  await expect(scanBox(page)).toHaveValue('');
});

test('GPUR-04 GPUR-05 GPUR-06 same product twice, product not found, remove a line (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  const { salt, butter } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page);
  await add(page, '8901000000019');
  await setLine(page, salt, { qty: '50', cost: '20' });
  // GPUR-04
  await add(page, '8901000000019');
  await expect(page.getByText('Salt 1 kg is already on the bill. Change its quantity.')).toBeVisible();
  await expect(page.getByLabel('Quantity of Salt 1 kg')).toHaveCount(1);
  await expect(page.getByLabel('Quantity of Salt 1 kg')).toHaveValue('50');
  // GPUR-05
  await add(page, 'xyz', true);
  await expect(page.getByText('No product found for xyz. Add it under Grocery products first.')).toBeVisible();
  await add(page, '8901000009999');
  await expect(page.getByText('No product found for 8901000009999. Add it under Grocery products first.')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  // GPUR-06
  await add(page, '8901000000026');
  await setLine(page, butter, { qty: '24', cost: '48' });
  await expect(billTotal(page)).toHaveText('Bill total: ₹2152.00');
  await page.getByRole('button', { name: 'Remove Butter 100 g' }).click();
  await expect(lineRow(page, butter)).toHaveCount(0);
  await expect(billTotal(page)).toHaveText('Bill total: ₹1000.00');
  await add(page, '8901000000026');
  await expect(lineRow(page, butter)).toBeVisible();
  await expect(page.getByText('is already on the bill')).toHaveCount(0);
});

test('GPUR-07 loose product in kg', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  const { sugar } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page, SHREE, 'ST/1003');
  await add(page, 'sugar', true);
  await expect(lineRow(page, sugar)).toContainText('Kg');
  await expect(page.getByLabel('Quantity of Sugar loose')).toHaveValue('1');
  await expect(page.getByLabel('MRP of Sugar loose')).toHaveValue('44');
  await setLine(page, sugar, { qty: '1.255', cost: '40' });
  await expect(amountOf(page, sugar)).toHaveText('₹50.20');
  await setLine(page, sugar, { qty: '10.5' });
  await expect(amountOf(page, sugar)).toHaveText('₹420.00');
  await expect(billTotal(page)).toHaveText('Bill total: ₹420.00');
  await saveBill(page);
  await expect(page.getByText('Bill ST/1003 from Shree Traders saved: ₹420.00.')).toBeVisible();
  await page.goto('/retail/stock');
  const row = page.getByTestId(`retail-stock-${sugar.id}`);
  await expect(row).toContainText('10.500 Kg');
  await expect(row.locator('td').nth(3)).toHaveText('₹420.00');
});

test('GPUR-08 a lower MRP brings the selling price down', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur', { stock: true });
  const { butter } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page, SHREE, 'ST/1004');
  await add(page, '8901000000026');
  await setLine(page, butter, { qty: '12', cost: '47', mrp: '55' });
  await expect(amountOf(page, butter)).toHaveText('₹564.00');
  await saveBill(page);
  await expect(page.getByText('Bill ST/1004 from Shree Traders saved: ₹564.00.')).toBeVisible();
  expect(await product(shop.api, butter)).toMatchObject({ mrp: 55, sellingPrice: 55, costPrice: 47 });
  const row = (await ok(await shop.api.get('/api/retail/stock'))).find((r: { productId: number }) => r.productId === butter.id);
  expect(row).toMatchObject({ onHand: 36, stockValue: 1692 });
});

test('GPUR-09 a higher MRP keeps the selling price, an empty MRP keeps the old one', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur', { stock: true });
  const { salt, detergent } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page, SHREE, 'ST/1005');
  await add(page, '8901000000019');
  await setLine(page, salt, { qty: '10', cost: '22', mrp: '30' });
  await add(page, '8901000000057');
  await setLine(page, detergent, { qty: '5', cost: '112', mrp: '' });
  await expect(billTotal(page)).toHaveText('Bill total: ₹780.00');
  await saveBill(page);
  await expect(page.getByText('Bill ST/1005 from Shree Traders saved: ₹780.00.')).toBeVisible();
  expect(await product(shop.api, salt)).toMatchObject({ mrp: 30, sellingPrice: 25, costPrice: 22 });
  expect(await product(shop.api, detergent)).toMatchObject({ mrp: 140, costPrice: 112 });
  await page.getByRole('button', { name: 'Open bill ST/1005 from Shree Traders' }).click();
  await expect(page.getByTestId(`retail-purchase-detail-${detergent.id}`).locator('td').nth(3)).toHaveText('');
  await expect(page.getByTestId(`retail-purchase-detail-${salt.id}`).locator('td').nth(3)).toHaveText('₹30.00');
});

test('GPUR-10 the last cost price and MRP are filled in', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur', { stock: true });
  const { salt } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page);
  await add(page, '8901000000019');
  await expect(page.getByLabel('Quantity of Salt 1 kg')).toHaveValue('1');
  await expect(page.getByLabel('Cost price of Salt 1 kg')).toHaveValue('20');
  await expect(page.getByLabel('MRP of Salt 1 kg')).toHaveValue('28');
  await expect(amountOf(page, salt)).toHaveText('₹20.00');
  // After a bill like GPUR-09 (cost 22, MRP 30) the new figures are filled in.
  await page.getByRole('button', { name: 'Back to the list' }).click();
  await addPurchase(shop.api, { supplier: SHREE, billNo: 'ST/1005', lines: [{ productId: salt.id, quantity: 10, costPrice: 22, mrp: 30 }] });
  await newBill(page);
  await add(page, '8901000000019');
  await expect(page.getByLabel('Cost price of Salt 1 kg')).toHaveValue('22');
  await expect(page.getByLabel('MRP of Salt 1 kg')).toHaveValue('30');
});

test('GPUR-11 checks on the bill header (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  await openPurchases(page, shop.email);
  await newBill(page, '   ', 'ST/1080');
  await add(page, '8901000000019');
  await setLine(page, shop.p.salt, { cost: '20' });
  await expectError(page, "Type the supplier's name.");
  await page.getByLabel('Supplier', { exact: true }).fill('');
  await expectError(page, "Type the supplier's name.");
  await page.getByLabel('Supplier', { exact: true }).fill(SHREE);
  await page.getByLabel('Bill number', { exact: true }).fill('');
  await expectError(page, "Type the supplier's bill number.");
  await page.getByLabel('Bill number', { exact: true }).fill('ST/1080');
  await page.getByLabel('Bill date').fill(await browserDay(page, 1));
  await expectError(page, "The bill date can't be in the future.");
  await page.getByLabel('Bill date').fill(await browserDay(page, 0));
  await page.getByRole('button', { name: 'Remove Salt 1 kg' }).click();
  await expectError(page, 'Add at least one product.');
  // Step 5: the boxes stop at 100, 40 and 200 characters.
  for (const [label, max] of [['Supplier', 100], ['Bill number', 40], ['Note', 200]] as const) {
    const box = page.getByLabel(label, { exact: true });
    await box.fill('');
    await box.pressSequentially('a'.repeat(max + 1));
    await expect(box).toHaveValue('a'.repeat(max));
  }
  expect(await purchases(shop.api)).toHaveLength(0);
});

test('GPUR-12 checks on the line quantity (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  const { salt, sugar } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page, SHREE, 'ST/1090');
  await add(page, '8901000000019');
  await setLine(page, salt, { cost: '20' });
  for (const [qty, text] of [
    ['', 'Line 1: Type the quantity.'],
    ['ten', 'Line 1: Use numbers only, like 12 or 1.5.'],
    ['0', 'Line 1: The quantity must be more than 0, up to 1,00,000.'],
    ['-5', 'Line 1: Use numbers only, like 12 or 1.5.'],
    ['1.5', 'Line 1: Pieces and packs are counted in whole numbers.'],
    ['100001', 'Line 1: The quantity must be more than 0, up to 1,00,000.'],
  ]) {
    await setLine(page, salt, { qty });
    await expectError(page, text);
  }
  await setLine(page, salt, { qty: '1' });
  await add(page, 'sugar', true);
  await setLine(page, sugar, { cost: '40', qty: '1.2345' });
  await expectError(page, 'Line 2: Use at most 3 decimals for kg and litre.');
  expect(await purchases(shop.api)).toHaveLength(0);
});

test('GPUR-13 checks on the cost price and MRP (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  const { salt } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page, SHREE, 'ST/1091');
  await add(page, '8901000000019');
  for (const [cost, mrp, text] of [
    ['', '28', 'Line 1: Type the cost price.'],
    ['abc', '28', 'Line 1: Use numbers only in prices, like 45 or 45.50.'],
    ['0', '28', 'Line 1: Prices must be more than 0, up to 10,00,000.'],
    ['20.555', '28', 'Line 1: Use at most 2 decimals in prices.'],
    ['20', 'abc', 'Line 1: Use numbers only in prices, like 45 or 45.50.'],
    ['20', '1000001', 'Line 1: Prices must be more than 0, up to 10,00,000.'],
  ]) {
    await setLine(page, salt, { cost, mrp });
    await expectError(page, text);
  }
  expect(await purchases(shop.api)).toHaveLength(0);
  await setLine(page, salt, { cost: '20.50', mrp: '28.00' });
  await expect(amountOf(page, salt)).toHaveText('₹20.50');
  await saveBill(page);
  await expect(page.getByText('Bill ST/1091 from Shree Traders saved: ₹20.50.')).toBeVisible();
});
