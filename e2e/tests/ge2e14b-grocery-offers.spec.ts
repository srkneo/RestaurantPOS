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

test('GOFR-11 another business sees none of the offers and bills full price (neg)', async ({ page, browser }) => {
  await groceryShop('GE2E Ofr', { offers: true });
  const other = await groceryShop('GE2E Ofr Other', { products: ['biscuits'] });
  await openOffers(page, other.email);
  await expect(page.getByText('No offers yet.')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(0);
  expect(await offersOf(other.api)).toEqual([]);

  const till = await (await browser.newContext()).newPage();
  await counterAsCashier(till, other, `3*${BISCUITS}`);
  await expectLine(till, other.p.biscuits, 90, null);
  await expect(total(till)).toHaveText(rs(90));
});

test('GOFR-12 buy 2 get 1 free at the counter, maths', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr');
  await b2g1(shop);
  await counterAsCashier(page, shop, BISCUITS);
  await offerTable(page, shop.p.biscuits, B2G1, [[1, 0, 30], [2, 0, 60], [3, 30, 60], [4, 30, 90], [5, 30, 120], [6, 60, 120], [7, 60, 150]]);
  // A part piece is refused (neg).
  await qtyOf(page, 'Biscuits 250 g').fill('2.5');
  await expect(page.getByRole('alert')).toHaveText('Biscuits 250 g is sold in whole pieces.');
});

test('GOFR-13 a price for many at the counter, maths', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr');
  await threeFor70(shop);
  await counterAsCashier(page, shop, `2*${SALT}`);
  await offerTable(page, shop.p.salt, '3 for ₹70', [[2, 0, 50], [3, 5, 70], [4, 5, 95], [6, 10, 140], [7, 10, 165]]);
});

test('GOFR-14 GOFR-15 the offer comes off before the bill discount, and the bill prints it under its line', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr', { offers: true, discounts: true });
  await page.addInitScript(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => { (window as unknown as { printed: number }).printed += 1; };
  });
  await counterAsCashier(page, shop, `3*${BISCUITS}`, `3*${SALT}`, '8901000000026');
  await expectLine(page, shop.p.biscuits, 60, 'Buy 2 get 1 free: you save ₹30.00');
  await expectLine(page, shop.p.salt, 70, '3 for ₹70: you save ₹5.00');
  await expectLine(page, shop.p.butter, 56, null);

  await page.getByLabel('Shop discount').selectOption({ label: 'Senior citizen (5% off)' });
  const side = (label: string) => page.getByLabel('Bill total', { exact: true }).locator('dl > div').filter({ hasText: label });
  await expect(side('Discount')).toContainText('-₹9.30');
  await expect(side('Round off')).toContainText('₹0.30');
  await expect(total(page)).toHaveText(rs(177));
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹55.00');

  await page.getByRole('button', { name: 'Take payment' }).click();
  await expect(page.getByRole('dialog', { name: 'Take ₹177.00' })).toBeVisible();
  await page.getByLabel('Cash', { exact: true }).fill('200');
  await expect(page.getByTestId('retail-pay-check')).toHaveText('Give back ₹23.00');
  await page.getByRole('button', { name: 'Save bill' }).click();

  // GOFR-15: the printed bill.
  const receipt = page.getByTestId('retail-receipt');
  await expect(receipt).toBeVisible({ timeout: 10_000 });
  const item = (name: string) => receipt.getByRole('row').filter({ hasText: name });
  await expect(item('Biscuits 250 g')).toContainText('Offer Buy 2 get 1 free: -30.00');
  await expect(item('Biscuits 250 g')).toContainText('60.00');
  await expect(item('Salt 1 kg')).toContainText('Offer 3 for ₹70: -5.00');
  await expect(item('Butter 100 g')).not.toContainText('Offer');
  await expect(receipt.getByText('Offer 3 for ₹70: -5.00')).toHaveCSS('font-style', 'italic');
  const sum = (label: string) => receipt.locator('dl > div').filter({ hasText: label });
  await expect(sum('Discount Senior citizen')).toContainText('-₹9.30');
  await expect(sum('Round off')).toContainText('₹0.30');
  await expect(sum('Total')).toContainText('₹177.00');
  await expect(sum('Cash')).toContainText('₹200.00');
  await expect(sum('Change')).toContainText('₹23.00');
  await expect(receipt.getByTestId('retail-saved')).toHaveText('You saved ₹55.00 on MRP ₹232.00');
  const hsn = receipt.getByRole('table', { name: 'GST by HSN code' });
  await expect(hsn.locator('tr', { hasText: '2501' }).locator('td')).toHaveText(['2501', '5%', '63.33', '1.59', '1.58']);
  await expect(hsn.locator('tr', { hasText: '0405' }).locator('td')).toHaveText(['0405', '12%', '47.50', '2.85', '2.85']);
  await expect(hsn.locator('tr', { hasText: '1905' }).locator('td')).toHaveText(['1905', '18%', '48.31', '4.35', '4.34']);
  await page.getByRole('button', { name: 'Print bill' }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
});

test('GOFR-16 the offer appears live as pieces are scanned; the bill sends only product and quantity', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr');
  await b2g1(shop);
  const p = shop.p.biscuits;
  await counterAsCashier(page, shop, `2*${BISCUITS}`);
  await expectLine(page, p, 60, null);
  await expect(total(page)).toHaveText(rs(60));
  await scan(page, BISCUITS);
  await expect(qtyOf(page, p.name)).toHaveValue('3');
  await expect(tagOf(page, p)).toHaveText('Buy 2 get 1 free: you save ₹30.00');
  await expect(total(page)).toHaveText(rs(60));
  await qtyOf(page, p.name).fill('2');
  await expect(tagOf(page, p)).toHaveCount(0);
  await expect(total(page)).toHaveText(rs(60));

  // The server works the offer out again from product and quantity alone.
  await qtyOf(page, p.name).fill('3');
  const sent = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/retail/sales');
  const paid = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/retail/sales');
  await payOnScreen(page, { cash: 60 });
  expect((await sent).postDataJSON().lines).toEqual([{ productId: p.id, quantity: 3 }]);
  const bill = await (await paid).json();
  expect(bill.total).toBe(60);
  expect(bill.lines[0].offerSaving).toBe(30);
});

test('GOFR-17 a paid bill keeps its offer after the offer is switched off', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr', { offers: true, discounts: true });
  const { biscuits, salt, butter } = shop.p;
  const paid = await sell(shop.api, [[biscuits, 3], [salt, 3], [butter, 1]], { discountId: shop.d.senior.id });
  expect(paid.total).toBe(177);
  await switchOffer(shop.api, B2G1, false);
  const again = await ok(await shop.api.get(`/api/retail/sales/${paid.id}`));
  const line = again.lines.find((l: { productId: number }) => l.productId === biscuits.id);
  expect([line.total, line.offerName, line.offerSaving]).toEqual([60, B2G1, 30]);
  expect(again.total).toBe(177);
  // A new bill pays full price.
  await counterAsOwner(page, shop, `3*${BISCUITS}`);
  await expectLine(page, biscuits, 90, null);
});

test('GOFR-18 a held bill takes the offers that are on when it is paid', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr');
  await b2g1(shop);
  const p = shop.p.biscuits;
  await counterAsCashier(page, shop, `3*${BISCUITS}`);
  await expect(amountOf(page, p)).toHaveText(rs(60));
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await expect(page.getByRole('button', { name: 'Held bills (1)' })).toBeVisible();

  await switchOffer(shop.api, B2G1, false);
  await page.reload();
  await expect(scanBox(page)).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Held bills (1)' }).click();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expectLine(page, p, 90, null);
  const receipt = await payOnScreen(page, { cash: 90 });
  await expect(receipt.locator('dl > div').filter({ hasText: 'Total' })).toContainText(rs(90));
  await expect(receipt).not.toContainText('Offer');
});

// Mahesh's rule (15 Dec 2026): one piece back from an offer line refunds what the customer paid for the line (after the
// offer and its share of the bill discount) divided by the pieces, rounded to paise; the last piece gives back the rest.
// Here 3 biscuits cost 60 with buy 2 get 1, and 57 after the 5% senior citizen discount: 19 a piece.
test('GOFR-19 a return from an offer line gives back the line total divided by the pieces', async () => {
  const shop = await groceryShop('GE2E Ofr', { offers: true, discounts: true });
  const { biscuits, salt, butter } = shop.p;
  const bill = await sell(shop.api, [[biscuits, 3], [salt, 3], [butter, 1]], { discountId: shop.d.senior.id });
  const back = (quantity: number) => shop.api.post(`/api/retail/returns/bill/${bill.number}`,
    { data: { lines: [{ position: 1, quantity }], refund: 'cash', reason: 'Damaged' } });
  expect((await ok(await back(1))).amount).toBe(19);
  expect((await ok(await back(2))).amount).toBe(38);
  await expectRefused(await back(1), 400, 'only 0 of Biscuits 250 g can still be returned.');
});

test('GOFR-20 reports use the offer price', async ({ page }) => {
  const shop = await groceryShop('GE2E Ofr', { products: ['biscuits'] });
  await b2g1(shop);
  const bill = await sell(shop.api, [[shop.p.biscuits, 3]], { cash: 60 });
  expect(bill.total).toBe(60);
  // A new shop, so today's figures are this bill alone.
  const report = await ok(await shop.api.get('/api/retail/reports/sales'));
  expect([report.sales, report.saving, report.cashIn]).toEqual([60, 30, 60]);
  const row = report.byHsn.find((r: { hsn: string }) => r.hsn === '1905');
  expect([row.rate, row.taxable, row.tax, row.cgst, row.sgst, row.total]).toEqual([18, 50.85, 9.15, 4.58, 4.57, 60]);
  const top = report.topProducts.find((r: { productId: number }) => r.productId === shop.p.biscuits.id);
  expect([top.quantity, top.amount]).toEqual([3, 60]);

  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/reports');
  await expect(page.getByRole('row', { name: 'Billed ₹60.00' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('row', { name: 'Customers saved on MRP ₹30.00' })).toBeVisible();
  await expect(page.getByTestId('retail-report-cash-in')).toHaveText(rs(60));
});
