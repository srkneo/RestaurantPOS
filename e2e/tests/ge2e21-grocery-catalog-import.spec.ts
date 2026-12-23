import { test, expect } from '@playwright/test';
import { ok, platformApi, signIn, OWNER_PASSWORD } from './support/pos';
import { expectRefused } from './support/biz';
import { groceryShop, uniqueEan } from './support/grocery';

// P6-06c (Mahesh, 15 Dec 2026): the platform owner imports Open Food Facts rows into the shared product list (GSTR-06).
// The catalog is shared by every shop, so each run uses new barcodes.

const row = (barcode: string, name: string) => ({
  barcode, name, localName: null, brand: 'E2E', packSize: '70 g', unit: 'pack', category: 'Noodles, sauces and ready mixes', hsn: '1902', gstRate: 5, mrp: null,
});

test('GSTR-06 imported Open Food Facts rows fill the product form with the ODbL line', async ({ page }) => {
  const code = uniqueEan('890');
  const platform = await platformApi();
  try {
    expect(await ok(await platform.post('/api/catalog/import', { data: { source: 'off', items: [row(code, 'E2E Masala Noodles 70 g'), row('123', 'Bad')] } })))
      .toEqual({ added: 1, updated: 0, kept: 0, rejected: 1, problems: ['Row 2: 123 is not a valid 13-digit EAN barcode.'] });
    expect(await ok(await platform.post('/api/catalog/import', { data: { source: 'off', items: [row(code, 'E2E Masala Noodles 70 g')] } })))
      .toMatchObject({ added: 0, updated: 1 });
  } finally {
    await platform.dispose();
  }

  const shop = await groceryShop('Import Kirana', { products: [] });
  expect(await ok(await shop.api.get(`/api/catalog/barcode/${code}`))).toMatchObject({ name: 'E2E Masala Noodles 70 g', source: 'off', hsn: '1902' });
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/products');
  await page.getByRole('button', { name: 'Add product' }).click();
  const box = page.getByLabel("Scan the maker's barcode");
  await box.fill(code);
  await box.press('Enter');
  await expect(page.getByText(/Product data from Open Food Facts \(openfoodfacts\.org\), ODbL licence\./)).toBeVisible();
  await expect(page.getByLabel('Product name')).toHaveValue('E2E Masala Noodles 70 g');

  await expectRefused(await shop.api.post('/api/catalog/import', { data: { source: 'off', items: [row(uniqueEan('890'), 'Shop try')] } }), 403);
});
