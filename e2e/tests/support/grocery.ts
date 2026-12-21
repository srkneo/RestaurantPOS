import { expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';
import { addStaff, ok, setPin, signIn, uid } from './pos';
import { newBusiness, putStore, type Biz } from './biz';

// GE2E01 (Mahesh, 15 Dec 2026): shared helpers for the grocery end-to-end tests (docs: docs/grocery-manual-test-plan.md).
// Every spec makes its own grocery business through the platform account, so tests never share products, bills or stock.
// The products, discounts, supplier bill, khata customers and offers are the plan's section 0 test data.

export type ProductKey = 'salt' | 'butter' | 'biscuits' | 'detergent' | 'sugar' | 'rice' | 'papad';
export type DiscountKey = 'senior' | 'staff' | 'regular' | 'damaged' | 'festival';
export type CustomerKey = 'ramesh' | 'sita' | 'mohan';

export interface Product {
  id: number; name: string; localName: string | null; shortCode: string | null; hsn: string | null; gstRate: number;
  mrp: number; sellingPrice: number; costPrice: number | null; unit: string; isActive: boolean; barcodes: string[]; saving: number;
}
export interface Discount { id: number; name: string; percent: number; maxAmount: number | null; isActive: boolean }
export interface Customer { id: number; name: string; phone: string | null; creditLimit: number; isActive: boolean; balance: number; available: number }
export interface BillLine { productId: number; name: string; hsn: string | null; gstRate: number; unit: string; quantity: number; mrp: number; price: number; total: number; saving: number }
export interface HsnRow { hsn: string; gstRate: number; taxable: number; cgst: number; sgst: number }
export interface Bill {
  id: number | null; number: number | null; status: string; holdName: string | null; lines: BillLine[]; mrpTotal: number; gross: number;
  discountName: string | null; discount: number; roundOff: number; total: number; saving: number; hsn: HsnRow[];
  cash: number; upi: number; change: number; paidAt: string | null; khata?: number; customerId?: number | null;
  // GAP02b: the printed bill number (INV/26-27/5) and its financial year (2026), null while held.
  billNo?: string | null; year?: number | null;
}

// Plan 0.3. Prices include GST. Sugar is loose (sold by the kg); papad has no HSN (only GBIL-05 and GPRT-05).
export const PRODUCTS: Record<ProductKey, Record<string, unknown>> = {
  salt: { name: 'Salt 1 kg', barcodes: ['8901000000019'], mrp: 28, sellingPrice: 25, gstRate: 5, hsn: '2501', unit: 'pack' },
  butter: { name: 'Butter 100 g', barcodes: ['8901000000026'], mrp: 58, sellingPrice: 56, gstRate: 12, hsn: '0405', unit: 'piece' },
  biscuits: { name: 'Biscuits 250 g', barcodes: ['8901000000033', '8901000000040'], mrp: 30, sellingPrice: 30, gstRate: 18, hsn: '1905', unit: 'pack' },
  detergent: { name: 'Detergent 1 kg', barcodes: ['8901000000057'], mrp: 140, sellingPrice: 130, gstRate: 18, hsn: '3402', unit: 'pack', shortCode: 'DET1' },
  sugar: { name: 'Sugar loose', barcodes: [], mrp: 44, sellingPrice: 44, gstRate: 5, hsn: '1701', unit: 'kg', shortCode: 'SUG1' },
  rice: { name: 'Rice 5 kg', barcodes: ['8901000000064'], mrp: 450, sellingPrice: 420, gstRate: 5, hsn: '1006', unit: 'pack' },
  papad: { name: 'Papad local', barcodes: [], mrp: 20, sellingPrice: 20, gstRate: 5, hsn: null, unit: 'pack' },
};
export const MAIN_PRODUCTS: ProductKey[] = ['salt', 'butter', 'biscuits', 'detergent', 'sugar', 'rice'];

// Plan 0.3: other barcodes. VALID_FREE is a valid EAN-13 on no product; BAD_CHECK has a wrong check digit.
export const VALID_FREE = '2000000000015';
export const BAD_CHECK = '8901000000018';
export const SPARE = ['8901000000071', '2000000000022'];

// Plan 0.4.
export const DISCOUNTS: Record<DiscountKey, { name: string; percent: number; maxAmount: number | null; isActive: boolean }> = {
  senior: { name: 'Senior citizen', percent: 5, maxAmount: 50, isActive: true },
  staff: { name: 'Staff', percent: 10, maxAmount: null, isActive: true },
  regular: { name: 'Regular customer', percent: 7.5, maxAmount: 20, isActive: true },
  damaged: { name: 'Damaged pack', percent: 10, maxAmount: null, isActive: true },
  festival: { name: 'Festival', percent: 0.5, maxAmount: null, isActive: false },
};
export const CUSTOMERS: Record<CustomerKey, { name: string; phone: string | null; creditLimit: number }> = {
  ramesh: { name: 'Ramesh Patel', phone: '9876500001', creditLimit: 2000 },
  sita: { name: 'Sita Shah', phone: '9876500002', creditLimit: 500 },
  mohan: { name: 'Mohan Lal', phone: null, creditLimit: 100000 },
};
// Plan 0.1: Test Kirana's store details (the GSTIN is a made-up test number).
export const STORE = { address: 'Station Road, Vadodara', phone: '9825012345', gstin: '24ABCDE1234F1Z5', receiptHeader: 'Fresh groceries daily', receiptFooter: 'Thank you, visit again' };

// ₹ with 2 decimals, as the grocery screens show money (ui/format.js formatMoney: no thousands commas).
export const rs = (value: number) => `₹${value.toFixed(2)}`;

// A valid EAN-13 with the given 12 first digits (the 13th is the check digit).
export function ean13(first12: string): string {
  expect(first12).toMatch(/^\d{12}$/);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return first12 + String((10 - (sum % 10)) % 10);
}
// A valid EAN-13 no earlier run used: for the shared catalog, which every business sees.
export const uniqueEan = (prefix = '890') => ean13((prefix + Date.now().toString().slice(-6) + String(Math.floor(Math.random() * 1000)).padStart(3, '0')).slice(0, 12).padEnd(12, '0'));

export interface Shop extends Biz {
  p: Record<ProductKey, Product>;
  d: Record<DiscountKey, Discount>;
  c: Record<CustomerKey, Customer>;
}

export interface ShopOptions {
  products?: ProductKey[]; // default: the six main products (not papad)
  store?: boolean; // store details of plan 0.1 (default true)
  discounts?: boolean; // the five discounts of plan 0.4
  stock?: boolean; // opening stock from supplier bill ST/1001 and reorder levels (butter 10, rice 3)
  customers?: boolean; // the three khata customers
  offers?: boolean; // biscuits buy 2 get 1 free, salt 3 for ₹70
}

// A grocery store or supermarket (outlet type "grocery") with the plan's test data. Its owner is signed in on shop.api.
export async function groceryShop(prefix: string, opts: ShopOptions = {}): Promise<Shop> {
  const biz = await newBusiness(prefix, { type: 'grocery' });
  const shop = { ...biz, p: {}, d: {}, c: {} } as Shop;
  if (opts.store !== false) await ok(await putStore(biz.api, STORE));
  for (const key of opts.products ?? MAIN_PRODUCTS) shop.p[key] = await addProduct(biz.api, PRODUCTS[key]);
  if (opts.discounts) {
    for (const key of Object.keys(DISCOUNTS) as DiscountKey[]) shop.d[key] = await addDiscount(biz.api, DISCOUNTS[key]);
  }
  if (opts.stock) await openingStock(shop);
  if (opts.customers) {
    for (const key of Object.keys(CUSTOMERS) as CustomerKey[]) shop.c[key] = await addCustomer(biz.api, CUSTOMERS[key]);
  }
  if (opts.offers) {
    await addOffer(biz.api, { name: 'Buy 2 get 1 free', kind: 'buyget', productId: shop.p.biscuits.id, buy: 2, free: 1 });
    await addOffer(biz.api, { name: '3 for ₹70', kind: 'multi', productId: shop.p.salt.id, buy: 3, price: 70 });
  }
  return shop;
}

export async function addProduct(api: APIRequestContext, data: Record<string, unknown>): Promise<Product> {
  return ok(await api.post('/api/retail/products', { data }));
}
// Changes some fields of a product (the PUT needs the whole product).
export async function changeProduct(api: APIRequestContext, product: Product, patch: Record<string, unknown>): Promise<APIResponse> {
  const current = await ok(await api.get(`/api/retail/products/${product.id}`));
  return api.put(`/api/retail/products/${product.id}`, { data: { ...current, ...patch } });
}
export async function addDiscount(api: APIRequestContext, data: Record<string, unknown>): Promise<Discount> {
  return ok(await api.post('/api/retail/discounts', { data }));
}
export async function addCustomer(api: APIRequestContext, data: Record<string, unknown>): Promise<Customer> {
  return ok(await api.post('/api/retail/khata/customers', { data }));
}
export async function addOffer(api: APIRequestContext, data: Record<string, unknown>) {
  return ok(await api.post('/api/retail/offers', { data }));
}

// Plan 0.4: supplier bill ST/1001 from Shree Traders as opening stock; reorder levels Butter 10, Rice 3.
export async function openingStock(shop: Shop) {
  const lines = [
    shop.p.salt && { productId: shop.p.salt.id, quantity: 50, costPrice: 20 },
    shop.p.butter && { productId: shop.p.butter.id, quantity: 24, costPrice: 48 },
    shop.p.detergent && { productId: shop.p.detergent.id, quantity: 10, costPrice: 110 },
    shop.p.rice && { productId: shop.p.rice.id, quantity: 5, costPrice: 380 },
  ].filter(Boolean);
  const purchase = await addPurchase(shop.api, { supplier: 'Shree Traders', billNo: 'ST/1001', lines });
  if (shop.p.butter) await ok(await shop.api.put(`/api/retail/stock/${shop.p.butter.id}/reorder`, { data: { level: 10 } }));
  if (shop.p.rice) await ok(await shop.api.put(`/api/retail/stock/${shop.p.rice.id}/reorder`, { data: { level: 3 } }));
  return purchase;
}
export async function addPurchase(api: APIRequestContext, data: Record<string, unknown>) {
  return ok(await api.post('/api/retail/purchases', { data: { billDate: new Date().toISOString().slice(0, 10), ...data } }));
}

export type Lines = Array<[Product, number]>;
const lineData = (lines: Lines) => lines.map(([product, quantity]) => ({ productId: product.id, quantity }));

// The bill as it would be paid now, without saving it.
export function quoteRes(api: APIRequestContext, lines: Lines, extra: Record<string, unknown> = {}) {
  return api.post('/api/retail/sales/quote', { data: { lines: lineData(lines), ...extra } });
}
export async function quote(api: APIRequestContext, lines: Lines, extra: Record<string, unknown> = {}): Promise<Bill> {
  return ok(await quoteRes(api, lines, extra));
}
// Saves a bill. Unless cash, upi or khata is given, the whole quoted total is paid in cash.
export function saleRes(api: APIRequestContext, lines: Lines, extra: Record<string, unknown> = {}) {
  return api.post('/api/retail/sales', { data: { lines: lineData(lines), ...extra } });
}
export async function sell(api: APIRequestContext, lines: Lines, extra: Record<string, unknown> = {}): Promise<Bill> {
  const pays = 'cash' in extra || 'upi' in extra || 'khata' in extra || extra.hold === true;
  const data = pays ? extra : { ...extra, cash: (await quote(api, lines, extra)).total };
  return ok(await saleRes(api, lines, data));
}
export async function hold(api: APIRequestContext, lines: Lines, extra: Record<string, unknown> = {}): Promise<Bill> {
  return ok(await saleRes(api, lines, { ...extra, hold: true }));
}
export async function stockOf(api: APIRequestContext, product: Product): Promise<number> {
  const rows: Array<{ productId: number; onHand: number }> = await ok(await api.get('/api/retail/stock'));
  return Number(rows.find((r) => r.productId === product.id)?.onHand ?? 0);
}

// A staff member of the shop (password STAFF_PASSWORD from pos.ts). A manager gets PIN 1234.
export async function staffOf(shop: Biz, role: 'manager' | 'cashier' | 'kitchen') {
  const staff = await addStaff(shop.api, role, `${shop.name} ${role} ${uid()}`);
  if (role === 'manager') await setPin(shop.api, staff.id, '1234');
  return staff as { id: string; email: string; password: string };
}

// The counter screen: opens it signed in as the given user (the owner by default).
export async function openCounter(page: Page, email: string, password: string) {
  await signIn(page, email, password);
  await page.goto('/retail/billing');
  await expect(scanBox(page)).toBeVisible({ timeout: 10_000 });
}
export const scanBox = (page: Page) => page.getByLabel('Scan barcode or type code or name');
// A USB scanner types the code and presses Enter.
export async function scan(page: Page, code: string) {
  const box = scanBox(page);
  await box.fill(code);
  await box.press('Enter');
}
export const qtyOf = (page: Page, name: string) => page.getByLabel(`Quantity of ${name}`);
export const total = (page: Page) => page.getByTestId('retail-total');
// Take payment, type the amounts, check the dialog's line, Save bill. Returns the receipt.
export async function payOnScreen(page: Page, amounts: { cash?: number; upi?: number }, check?: string) {
  await page.getByRole('button', { name: 'Take payment' }).click();
  if (amounts.cash !== undefined) await page.getByLabel('Cash', { exact: true }).fill(String(amounts.cash));
  if (amounts.upi !== undefined) await page.getByLabel('UPI', { exact: true }).fill(String(amounts.upi));
  if (check) await expect(page.getByTestId('retail-pay-check')).toHaveText(check);
  await page.getByRole('button', { name: 'Save bill' }).click();
  const receipt = page.getByTestId('retail-receipt');
  await expect(receipt).toBeVisible({ timeout: 10_000 });
  return receipt;
}
