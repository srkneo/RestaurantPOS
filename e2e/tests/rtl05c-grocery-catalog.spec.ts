import { test, expect } from '@playwright/test';
import { ok, ownerApi, platformApi, signIn, uid } from './support/pos';

// A random maker's barcode (EAN-13 with its check digit), so every run uses a code nobody has.
function randomEan(): string {
  const body = '890' + Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join('');
  const sum = body.split('').reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return body + String((10 - (sum % 10)) % 10);
}

// RTL05b and RTL05c (Mahesh, 15 Dec 2026): a shop's new product goes to the platform owner's review list; once
// approved, any owner who scans that barcode in the add form gets the form filled, and types only the price.
test('RTL05c owner scans a maker barcode and the shared product list fills the form', async ({ page }) => {
  const code = randomEan();
  const name = `Rtl Catalog ${uid()}`;
  const owner = await ownerApi();
  await ok(await owner.post('/api/retail/products', { data: { name, gstRate: 18, hsn: '1905', mrp: 40, sellingPrice: 38, unit: 'pack', barcodes: [code] } }));

  // Only the platform owner sees and decides the review list (negative for the shop owner).
  expect((await owner.get('/api/catalog/suggestions')).status()).toBe(403);
  const platform = await platformApi();
  const waiting = await ok(await platform.get('/api/catalog/suggestions'));
  const mine = waiting.find((s: { barcode: string }) => s.barcode === code);
  expect(mine).toBeTruthy();
  expect(mine.sellingPrice).toBeUndefined();
  await ok(await platform.post(`/api/catalog/suggestions/${mine.id}/approve`, { data: { brand: 'Rtl Brand', packSize: '100 g' } }));
  const found = await ok(await owner.get(`/api/catalog/barcode/${code}`));
  expect(found.brand).toBe('Rtl Brand');

  await signIn(page);
  await page.goto('/retail/products');
  await page.getByRole('button', { name: 'Add product' }).click({ timeout: 5000 });
  const scan = page.getByLabel("Scan the maker's barcode");
  await scan.fill(code);
  await scan.press('Enter');
  await expect(page.getByText(/Filled from the shared product list/)).toBeVisible({ timeout: 5000 });
  await expect(page.getByLabel('Product name')).toHaveValue(name);
  await expect(page.getByLabel('MRP (₹)')).toHaveValue('40');
  await expect(page.getByLabel('Selling price (₹)')).toHaveValue('');
  await expect(page.getByLabel('Barcodes (one per line)')).toHaveValue(code);

  // A code the list does not have yet stays in the barcodes and is marked for review (negative).
  const unknown = randomEan();
  await scan.fill(unknown);
  await page.getByRole('button', { name: 'Fill' }).click();
  await expect(page.getByText(/not in the shared product list yet/)).toBeVisible({ timeout: 5000 });
  await expect(page.getByLabel('Barcodes (one per line)')).toHaveValue(`${code}\n${unknown}`);

  // Not a maker barcode: the server's message shows (negative).
  await scan.fill('12345');
  await scan.press('Enter');
  await expect(page.getByRole('alert')).toContainText("The shared catalog has only makers' 13-digit EAN barcodes.");
  await page.getByRole('button', { name: 'Cancel' }).click();
});
