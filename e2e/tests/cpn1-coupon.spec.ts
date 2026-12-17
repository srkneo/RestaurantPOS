import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, signIn, uid } from './support/pos';

// CPN1 (Mahesh, 13 Dec 2026): the owner makes a coupon on the Offers page; the cashier applies it in the bill window.
test('CPN1 coupon made on the Offers page and used on a bill', async ({ page }) => {
  const id = uid();
  const code = `E2E${id}`.replace(/[^A-Za-z0-9]/g, '').slice(0, 20).toUpperCase();
  const api = await ownerApi();
  const category = await addCategory(api, `Cpn Cat ${id}`);
  const thali = `Cpn Thali ${id}`;
  await addItem(api, { name: thali, price: 400, taxRate: 0, categoryId: category.id, sortOrder: 1 });

  await signIn(page);
  await page.goto('/admin/offers');
  await page.getByRole('button', { name: 'Add coupon' }).click();
  await page.getByLabel('Code').fill(code);
  await page.getByLabel('Discount (%)').fill('10');
  await page.getByLabel('Number of uses (empty for no limit)').fill('1');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId(`coupon-row-${code}`)).toContainText('0 of 1');

  await page.goto('/pos?type=Takeaway');
  await addOnPos(page, thali);
  await page.getByLabel('Customer name').fill(`Cpn Ravi ${id}`);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order', exact: true }).click(),
  ]);
  expect(placed.status()).toBe(200);
  const orderId = (await placed.json()).orderId;

  await page.getByRole('button', { name: 'Bill & pay' }).click();
  await page.getByLabel('Coupon code').fill('NOPE1');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Coupon NOPE1 is not valid.');

  await page.getByLabel('Coupon code').fill(code.toLowerCase());
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByTestId('coupon-chip')).toContainText(`Coupon ${code}: ₹40.00 off`);
  const [made] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === `/api/orders/${orderId}/bill` && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Make bill', exact: true }).click(),
  ]);
  expect(made.status(), await made.text()).toBe(201);
  const bill = await made.json();
  expect(Number(bill.discount)).toBe(40);
  expect(bill.couponCode).toBe(code);
  await expect(page.getByTestId('bill-discount-line')).toContainText(`Discount (coupon ${code})`);

  // The use is counted when the bill is paid.
  await ok(await api.post(`/api/bills/${bill.id}/payments`, { data: { method: 'Cash', amount: Number(bill.total), version: bill.version } }));
  const coupons = await ok(await api.get('/api/offers/coupons'));
  expect(coupons.find((c: { code: string }) => c.code === code).usedCount).toBe(1);
});
