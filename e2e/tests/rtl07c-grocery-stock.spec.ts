import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// RTL07c (Mahesh, 15 Dec 2026): the owner counts a grocery product, takes damaged packs out with a reason, sets the
// reorder level so it shows as low, and reads the moves behind the stock.
test('RTL07c owner counts stock, takes damage out and sets the reorder level', async ({ page }) => {
  const name = `Rtl Stock ${uid()}`;
  const api = await ownerApi();
  const product = await ok(await api.post('/api/retail/products', { data: { name, gstRate: 5, hsn: '1006', mrp: 80, sellingPrice: 75, unit: 'pack' } }));

  await signIn(page);
  await page.goto('/retail/stock');
  await page.getByLabel('Name, barcode or short code').fill(name, { timeout: 5000 });
  await page.getByRole('button', { name: 'Search' }).click();
  const row = page.getByTestId(`retail-stock-${product.id}`);
  await expect(row).toContainText('0 Pack', { timeout: 5000 });

  await row.getByRole('button', { name: `Count ${name}` }).click();
  await page.getByLabel('Counted on the shelf (Pack)').fill('10');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`${name}: stock is now 10 Pack.`)).toBeVisible({ timeout: 5000 });
  await expect(row).toContainText('10 Pack');

  await row.getByRole('button', { name: `Damage of ${name}` }).click();
  await page.getByLabel('Damaged quantity (Pack)').fill('2');
  await page.getByRole('button', { name: 'Save' }).click();
  // No reason: refused before anything is sent (negative).
  await expect(page.getByRole('alert')).toContainText('Say why, for example expired or broken pack.');
  await page.getByLabel('Reason').fill('Expired');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`${name}: 2 Pack taken out as damaged.`)).toBeVisible({ timeout: 5000 });
  await expect(row).toContainText('8 Pack');

  await row.getByRole('button', { name: `Reorder level of ${name}` }).click();
  await page.getByLabel('Reorder level (Pack)').fill('9');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('Low', { timeout: 5000 });
  await page.getByLabel('Only low stock').check();
  await expect(row).toBeVisible({ timeout: 5000 });

  await row.getByRole('button', { name: `Moves of ${name}` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Stock count', { timeout: 5000 });
  await expect(dialog).toContainText('Damage');
  await expect(dialog).toContainText('Expired');
  await dialog.getByRole('button', { name: 'Done' }).click();

  // The server refuses damage without a reason and half a pack too (negative).
  const noReason = await api.post(`/api/retail/stock/${product.id}/damage`, { data: { quantity: 1 } });
  expect(noReason.status()).toBe(400);
  expect((await noReason.json()).message).toBe('Say why, for example expired or broken pack.');
  const half = await api.post(`/api/retail/stock/${product.id}/count`, { data: { counted: 1.5 } });
  expect(half.status()).toBe(400);
  expect((await half.json()).message).toBe('Pieces and packs are counted in whole numbers.');
  const stock = await ok(await api.get(`/api/retail/stock?q=${encodeURIComponent(name)}`));
  expect(stock[0]).toMatchObject({ productId: product.id, onHand: 8, reorderLevel: 9, low: true });
});
