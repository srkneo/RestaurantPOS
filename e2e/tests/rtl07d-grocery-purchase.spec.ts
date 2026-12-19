import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// RTL07d (Mahesh, 15 Dec 2026): the owner types a supplier bill on the screen; the stock comes in, the cost price
// updates, and the same supplier bill can't be entered twice.
test('RTL07d owner enters a supplier bill and the stock comes in', async ({ page }) => {
  const id = uid();
  const name = `Rtl Buy ${id}`;
  const supplier = `Rtl Supplier ${id}`;
  const api = await ownerApi();
  const product = await ok(await api.post('/api/retail/products', { data: { name, gstRate: 5, hsn: '1006', mrp: 80, sellingPrice: 75, unit: 'pack' } }));

  await signIn(page);
  await page.goto('/retail/purchases');
  await page.getByRole('button', { name: 'Enter supplier bill' }).click({ timeout: 5000 });
  await page.getByLabel('Supplier', { exact: true }).fill(supplier);
  await page.getByLabel('Bill number').fill('B-1');
  await page.getByLabel('Scan or type a product').fill(name);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByLabel(`Quantity of ${name}`).fill('12', { timeout: 5000 });
  await page.getByLabel(`Cost price of ${name}`).fill('90');
  await page.getByRole('button', { name: 'Save bill' }).click();
  // Cost above the MRP is refused before anything is sent (negative).
  await expect(page.getByRole('alert')).toContainText('Line 1: The cost price is more than the MRP. Check the bill.');
  await page.getByLabel(`Cost price of ${name}`).fill('40');
  await expect(page.getByTestId('retail-purchase-total')).toContainText('₹480.00');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByText(`Bill B-1 from ${supplier} saved: ₹480.00.`)).toBeVisible({ timeout: 5000 });

  await page.getByLabel('Supplier or bill number').fill(supplier);
  await page.getByRole('button', { name: 'Search' }).click();
  const row = page.locator('tr', { hasText: supplier });
  await expect(row).toContainText('₹480.00', { timeout: 5000 });
  await row.getByRole('button', { name: `Open bill B-1 from ${supplier}` }).click();
  await expect(page.getByRole('dialog')).toContainText('12 Pack', { timeout: 5000 });
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();

  const stock = await ok(await api.get(`/api/retail/stock?q=${encodeURIComponent(name)}`));
  expect(stock[0]).toMatchObject({ productId: product.id, onHand: 12, costPrice: 40 });

  // The same supplier bill again, with other capitals, is refused (negative).
  const again = await api.post('/api/retail/purchases', { data: { supplier: supplier.toUpperCase(), billNo: 'B-1', lines: [{ productId: product.id, quantity: 1, costPrice: 40 }] } });
  expect(again.status()).toBe(409);
  expect((await again.json()).message).toBe("This supplier's bill is already entered. Open it from the purchase list.");
  const after = await ok(await api.get(`/api/retail/stock?q=${encodeURIComponent(name)}`));
  expect(after[0].onHand).toBe(12);
});
