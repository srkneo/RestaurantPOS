import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// A valid EAN-13 made from 12 digits and its check digit.
function ean13(twelve: string) {
  const sum = twelve.split('').reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return twelve + String((10 - (sum % 10)) % 10);
}

// RTL10 (Mahesh, 15 Dec 2026): the owner finds a product, asks for two shelf labels, sees the price, the MRP saving and
// the barcode on each, and prints them.
test('RTL10 owner prints shelf price labels with the barcode', async ({ page }) => {
  const id = uid();
  const name = `Rtl Label Dal ${id}`;
  const digits = String(Date.now()).slice(-9);
  const barcode = ean13(`890${digits}`);
  const api = await ownerApi();
  await ok(await api.post('/api/retail/products', { data: { name, gstRate: 5, hsn: '0713', mrp: 160, sellingPrice: 149, unit: 'pack', barcodes: [barcode] } }));

  await page.addInitScript(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => { (window as unknown as { printed: number }).printed += 1; };
  });
  await signIn(page);
  await page.goto('/retail/labels');
  await page.getByLabel('Product name or code').fill(name);
  await page.getByRole('button', { name: 'Find' }).click();
  const add = page.getByRole('button', { name: `Add ${name} to the labels` });
  await add.click({ timeout: 5000 });
  await add.click();
  await expect(page.getByLabel(`Labels for ${name}`)).toHaveValue('2');

  const labels = page.getByTestId('retail-label');
  await expect(labels).toHaveCount(2);
  await expect(labels.first()).toContainText('₹149.00');
  await expect(labels.first()).toContainText('MRP ₹160.00');
  await expect(labels.first()).toContainText('Save ₹11.00');
  await expect(labels.first().getByRole('img', { name: `Barcode ${barcode}` })).toBeVisible();

  // More than 50 labels for one product is refused and nothing prints (negative).
  await page.getByLabel(`Labels for ${name}`).fill('51');
  await expect(page.getByRole('alert')).toContainText(`Type how many labels ${name} needs, from 1 to 50.`);
  await expect(page.getByRole('button', { name: 'Print labels' })).toBeDisabled();

  await page.getByLabel(`Labels for ${name}`).fill('2');
  await page.getByLabel('Label size').selectOption('strip');
  await page.getByRole('button', { name: 'Print labels' }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
});
