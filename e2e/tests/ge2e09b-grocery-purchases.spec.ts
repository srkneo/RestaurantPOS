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

test('GPUR-14 cost price above the MRP is refused, equal is allowed (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  const { detergent } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page, SHREE, 'ST/1006');
  await add(page, '8901000000057');
  // Step 1 and 3 are checked on the screen; step 2 (no MRP typed) is refused by the server against the product's MRP 140.
  await setLine(page, detergent, { qty: '1', cost: '150', mrp: '140' });
  await expectError(page, 'Line 1: The cost price is more than the MRP. Check the bill.');
  await setLine(page, detergent, { mrp: '' });
  await expectError(page, 'Line 1: the cost price is more than the MRP. Check the bill.');
  await setLine(page, detergent, { cost: '136', mrp: '135' });
  await expectError(page, 'Line 1: The cost price is more than the MRP. Check the bill.');
  expect(await stockOf(shop.api, detergent)).toBe(0);
  await setLine(page, detergent, { cost: '140', mrp: '140' });
  await saveBill(page);
  await expect(page.getByText('Bill ST/1006 from Shree Traders saved: ₹140.00.')).toBeVisible();
  expect(await stockOf(shop.api, detergent)).toBe(1);
  expect(await purchases(shop.api)).toHaveLength(1);
});

test('GPUR-15 the same supplier bill entered twice is refused (neg)', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Pur', { stock: true });
  const { salt } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page, ' shree traders ', 'ST/1001');
  await add(page, '8901000000019');
  await setLine(page, salt, { qty: '1', cost: '20' });
  await expectError(page, DUPLICATE);
  await page.getByLabel('Supplier', { exact: true }).fill('SHREE TRADERS');
  await expectError(page, DUPLICATE);
  await page.getByRole('button', { name: 'Back to the list' }).click();
  await expect(listRows(page).filter({ hasText: 'ST/1001' })).toHaveCount(1);
  expect(await stockOf(shop.api, salt)).toBe(50);
  expect(await moves(shop.api, salt)).toHaveLength(1);
});

test('GPUR-16 the same bill number from another supplier is allowed', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur', { stock: true });
  const { salt } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page, 'Patel Distributors', 'ST/1001');
  await add(page, '8901000000019');
  await setLine(page, salt, { qty: '5', cost: '20' });
  await saveBill(page);
  await expect(page.getByText('Bill ST/1001 from Patel Distributors saved: ₹100.00.')).toBeVisible();
  await expect(listRows(page).filter({ hasText: 'ST/1001' })).toHaveCount(2);
  expect(await stockOf(shop.api, salt)).toBe(55);
});

test('GPUR-17 two people save the same bill at once: one saves, one is refused (neg)', async () => {
  const shop = await groceryShop('GE2E Pur');
  const { salt } = shop.p;
  const manager = await staffOf(shop, 'manager');
  const managerApi = await apiAs(manager.email, manager.password);
  const data = { supplier: SHREE, billNo: 'ST/1100', billDate: utcDay(0), lines: [{ productId: salt.id, quantity: 2, costPrice: 20 }] };
  const results = await Promise.all([shop.api, managerApi].map((api) => api.post('/api/retail/purchases', { data })));
  const saved = results.filter((r) => r.status() === 201);
  const refused = results.filter((r) => r.status() !== 201);
  expect(saved).toHaveLength(1);
  expect((await saved[0].json()).total).toBe(40);
  await expectRefused(refused[0], 409, DUPLICATE);
  expect((await purchases(shop.api)).filter((p) => p.billNo === 'ST/1100')).toHaveLength(1);
  expect(await stockOf(shop.api, salt)).toBe(2);
  await managerApi.dispose();
});

test('GPUR-18 a product switched off while the bill is open (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  const { biscuits } = shop.p;
  await openPurchases(page, shop.email);
  await newBill(page, SHREE, 'ST/1101');
  await add(page, '8901000000033');
  await setLine(page, biscuits, { qty: '1', cost: '20' });
  await ok(await changeProduct(shop.api, biscuits, { isActive: false })); // "another tab"
  await expectError(page, 'Line 1: this product is not in your list.');
  expect(await purchases(shop.api)).toHaveLength(0);
});

test('GPUR-19 list and search', async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await groceryShop('GE2E Pur');
  const { salt, butter, sugar } = shop.p;
  const line = (p: Product, quantity: number, costPrice: number) => ({ productId: p.id, quantity, costPrice });
  await addPurchase(shop.api, { supplier: SHREE, billNo: 'ST/1001', billDate: utcDay(-1), lines: [line(salt, 50, 20)] });
  await addPurchase(shop.api, { supplier: SHREE, billNo: 'ST/1003', lines: [line(sugar, 10.5, 40)] });
  await addPurchase(shop.api, { supplier: SHREE, billNo: 'ST/1004', lines: [line(butter, 12, 47)] });
  await addPurchase(shop.api, { supplier: 'Patel Distributors', billNo: 'ST/1001', lines: [line(salt, 5, 20)] });
  await openPurchases(page, shop.email);
  const headers = page.locator('thead th');
  for (const [i, name] of ['Bill date', 'Supplier', 'Bill number', 'Products', 'Total'].entries()) await expect(headers.nth(i)).toHaveText(name);
  // Newest bill date first; on the same date the last entered first.
  const order = ['Patel Distributors ST/1001', 'Shree Traders ST/1004', 'Shree Traders ST/1003', 'Shree Traders ST/1001'];
  await expect(listRows(page)).toHaveCount(4);
  for (const [i, text] of order.entries()) {
    const [supplier, billNo] = [text.slice(0, text.lastIndexOf(' ')), text.slice(text.lastIndexOf(' ') + 1)];
    await expect(listRows(page).nth(i).locator('td').nth(1)).toHaveText(supplier);
    await expect(listRows(page).nth(i).locator('td').nth(2)).toHaveText(billNo);
  }
  const search = async (q: string) => {
    await page.getByLabel('Supplier or bill number').fill(q);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
  };
  await search('shree');
  await expect(listRows(page)).toHaveCount(3);
  await expect(listRows(page).filter({ hasText: 'Patel' })).toHaveCount(0);
  await search('st/100');
  await expect(listRows(page)).toHaveCount(4);
  await search('PATEL');
  await expect(listRows(page)).toHaveCount(1);
  await expect(listRows(page).first()).toContainText('Patel Distributors');
  await search('zzz');
  await expect(page.getByText('No supplier bill matches.')).toBeVisible();
  await search('');
  await expect(listRows(page)).toHaveCount(4);
  // At most the 100 latest bills are listed.
  for (let i = 0; i < 97; i++) await addPurchase(shop.api, { supplier: 'Bulk Supplier', billNo: `BK-${i}`, lines: [line(salt, 1, 20)] });
  expect(await purchases(shop.api)).toHaveLength(100);
  await page.reload();
  await expect(listRows(page)).toHaveCount(100);
});

test('GPUR-20 open a saved bill', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  const { salt, butter, detergent, rice } = shop.p;
  const day = utcDay(-1);
  await addPurchase(shop.api, {
    supplier: SHREE, billNo: 'ST/1001', billDate: day, note: 'Opening stock', lines: [
      { productId: salt.id, quantity: 50, costPrice: 20, mrp: 28 }, { productId: butter.id, quantity: 24, costPrice: 48, mrp: 58 },
      { productId: detergent.id, quantity: 10, costPrice: 110, mrp: 140 }, { productId: rice.id, quantity: 5, costPrice: 380, mrp: 450 },
    ],
  });
  await openPurchases(page, shop.email);
  await page.getByRole('button', { name: 'Open bill ST/1001 from Shree Traders' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Bill ST/1001 from Shree Traders');
  await expect(dialog).toContainText(`${await shownDate(page, day)} · Opening stock`);
  const headers = dialog.locator('thead th');
  for (const [i, name] of ['Product', 'Quantity', 'Cost price (₹)', 'MRP (₹)', 'Amount'].entries()) await expect(headers.nth(i)).toHaveText(name);
  for (const [p, cells] of [
    [salt, ['Salt 1 kg', '50 Pack', '₹20.00', '₹28.00', '₹1000.00']], [butter, ['Butter 100 g', '24 Piece', '₹48.00', '₹58.00', '₹1152.00']],
    [detergent, ['Detergent 1 kg', '10 Pack', '₹110.00', '₹140.00', '₹1100.00']], [rice, ['Rice 5 kg', '5 Pack', '₹380.00', '₹450.00', '₹1900.00']],
  ] as const) {
    await expect(dialog.getByTestId(`retail-purchase-detail-${p.id}`).locator('td')).toHaveText([...cells]);
  }
  await expect(dialog).toContainText('Bill total: ₹5152.00');
  await expect(dialog.getByRole('button', { name: /edit|delete/i })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
});

test('GPUR-21 back to the list without saving', async ({ page }) => {
  const shop = await groceryShop('GE2E Pur');
  await openPurchases(page, shop.email);
  await newBill(page, SHREE, 'ST/1102');
  await add(page, '8901000000019');
  await add(page, '8901000000026');
  await page.getByRole('button', { name: 'Back to the list' }).click();
  await expect(page.getByText('No supplier bills yet. Enter one when goods arrive.')).toBeVisible();
  expect(await stockOf(shop.api, shop.p.salt)).toBe(0);
  await newBill(page);
  await expect(page.getByLabel('Supplier', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Bill number', { exact: true })).toHaveValue('');
  await expect(page.locator('[data-testid^="retail-purchase-line-"]')).toHaveCount(0);
  await expect(page.getByLabel('Bill date')).toHaveValue(await browserDay(page, 0));
});

test('GPUR-22 a manager enters a bill; a cashier cannot (neg)', async ({ page, browser }) => {
  const shop = await groceryShop('GE2E Pur');
  const { rice } = shop.p;
  const manager = await staffOf(shop, 'manager');
  await signIn(page, manager.email, manager.password);
  await mainNav(page).getByRole('button', { name: 'Products & stock', exact: true }).click();
  await mainNav(page).getByRole('link', { name: 'Supplier bills', exact: true }).click();
  await newBill(page, SHREE, 'ST/1007');
  await add(page, '8901000000064');
  await setLine(page, rice, { qty: '2', cost: '380' });
  await saveBill(page);
  await expect(page.getByText('Bill ST/1007 from Shree Traders saved: ₹760.00.')).toBeVisible();
  expect(await stockOf(shop.api, rice)).toBe(2);
  expect((await purchases(shop.api)).map((p) => p.billNo)).toEqual(['ST/1007']);

  const cashier = await staffOf(shop, 'cashier');
  const till = await (await browser.newContext()).newPage();
  await signIn(till, cashier.email, cashier.password);
  await expect(mainNav(till)).toBeVisible();
  const group = mainNav(till).getByRole('button', { name: 'Products & stock', exact: true });
  if (await group.count()) await group.click();
  await expect(mainNav(till).getByRole('link', { name: 'Supplier bills', exact: true })).toHaveCount(0);
  await till.goto('/retail/purchases');
  await expect(till.getByText('You do not have access to this page.')).toBeVisible();
  await expect(till.getByRole('button', { name: 'Enter supplier bill' })).toHaveCount(0);
  const cashierApi = await apiAs(cashier.email, cashier.password);
  expect((await cashierApi.get('/api/retail/purchases')).status()).toBe(403);
  const post = await cashierApi.post('/api/retail/purchases', { data: { supplier: SHREE, billNo: 'ST/1008', billDate: utcDay(0), lines: [{ productId: rice.id, quantity: 1, costPrice: 380 }] } });
  expect(post.status()).toBe(403);
  expect(await stockOf(shop.api, rice)).toBe(2);
  await cashierApi.dispose();
  await till.context().close();
});

test('GPUR-23 another business sees none of the bills and may use the same bill number (neg)', async ({ page }) => {
  const kirana = await groceryShop('GE2E Pur', { stock: true });
  const other = await groceryShop('GE2E Pur Other', { products: ['salt'] });
  await openPurchases(page, other.email);
  await expect(page.getByText('No supplier bills yet. Enter one when goods arrive.')).toBeVisible();
  await page.getByLabel('Supplier or bill number').fill('ST/1001');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('No supplier bill matches.')).toBeVisible();
  // Bill numbers are unique per business, not across businesses.
  await addPurchase(other.api, { supplier: SHREE, billNo: 'ST/1001', lines: [{ productId: other.p.salt.id, quantity: 3, costPrice: 20 }] });
  expect(await purchases(kirana.api)).toHaveLength(1);
  expect(await stockOf(kirana.api, kirana.p.salt)).toBe(50);
  // Test Kirana's product is not in the other business's list.
  const res = await other.api.post('/api/retail/purchases', { data: { supplier: SHREE, billNo: 'ST/1009', billDate: utcDay(0), lines: [{ productId: kirana.p.salt.id, quantity: 1, costPrice: 20 }] } });
  await expectRefused(res, 400, 'Line 1: this product is not in your list.');
});

test('GPUR-24 second outlet: its own list, duplicate check over the whole business', async () => {
  test.skip(true, 'Needs a second outlet; the app has no way to add one.');
});

test('GPUR-25 grocery billing not switched on (neg)', async ({ page }) => {
  const biz = await newBusiness('GE2E Pur Rest', { type: 'restaurant' });
  await signIn(page, biz.email, OWNER_PASSWORD);
  await page.goto('/retail/purchases');
  await expect(page.getByText('Grocery billing is not switched on for this shop.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enter supplier bill' })).toHaveCount(0);
  expect((await biz.api.get('/api/retail/purchases')).status()).toBe(403);
});
