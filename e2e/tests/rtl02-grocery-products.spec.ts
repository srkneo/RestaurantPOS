import { test, expect } from '@playwright/test';
import { ownerApi, signIn, uid } from './support/pos';

// RTL02 (Mahesh, 15 Dec 2026): the owner adds a grocery product with its barcode, finds it by scanning, and the same
// barcode cannot go on a second product.
test('RTL02 owner adds a grocery product and finds it by its barcode', async ({ page }) => {
  const id = uid();
  const name = `Rtl Atta ${id}`;
  const code = `E2E-${id}`.toUpperCase();

  await signIn(page);
  await page.goto('/retail/products');
  await page.getByRole('button', { name: 'Add product' }).click();
  await page.getByLabel('Product name').fill(name);
  await page.getByLabel('MRP (₹)').fill('310');
  await page.getByLabel('Selling price (₹)').fill('289');
  await page.getByLabel('Sold by').selectOption({ label: 'Pack' });
  await page.getByLabel('Barcodes (one per line)').fill(`${code.toLowerCase()}\n`);
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByText(`${name} saved.`)).toBeVisible({ timeout: 5000 });

  // A scanner types the code and presses Enter.
  const search = page.getByRole('searchbox', { name: 'Search by name, short code or barcode' });
  await search.fill(code);
  await search.press('Enter');
  const row = page.locator('tr', { hasText: name });
  await expect(row).toContainText(code);
  await expect(row).toContainText('Customer saves ₹21.00');

  // The same barcode on another product is refused (negative).
  await page.getByRole('button', { name: 'Add product' }).click();
  await page.getByLabel('Product name').fill(`Rtl Copy ${id}`);
  await page.getByLabel('MRP (₹)').fill('50');
  await page.getByLabel('Selling price (₹)').fill('45');
  await page.getByLabel('Barcodes (one per line)').fill(code);
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByRole('alert')).toContainText(`Barcode ${code} is already on ${name}.`);

  // A price above the MRP is refused by the server too (negative).
  const api = await ownerApi();
  const res = await api.post('/api/retail/products', { data: { name: `Rtl Bad ${id}`, gstRate: 5, mrp: 50, sellingPrice: 60 } });
  expect(res.status()).toBe(400);
  expect((await res.json()).message).toBe('The selling price cannot be more than the MRP.');
});
