import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// RTL11b (Mahesh, 15 Dec 2026): the owner sets "3 for a price" on a biscuit packet from the offers screen; a price
// that is not below what 3 cost now is refused; the bill then takes the offer off; switching it off ends it.
test('RTL11b owner adds a price-for-many offer that the bill uses', async ({ page }) => {
  const id = uid();
  const name = `Rtl Offer Biscuit ${id}`;
  const offer = `3 for 75 ${id}`;
  const api = await ownerApi();
  const product = await ok(await api.post('/api/retail/products', { data: { name, gstRate: 18, hsn: '1905', mrp: 30, sellingPrice: 28, unit: 'piece' } }));

  await signIn(page);
  await page.goto('/retail/offers');
  await page.getByRole('button', { name: 'Add offer' }).click();
  await page.getByLabel('Offer name').fill(offer);
  await page.getByLabel('Find the product (name or code)').fill(name);
  await page.getByRole('button', { name: 'Find' }).click();
  await page.getByRole('button', { name: `Pick ${name}` }).click({ timeout: 5000 });
  await page.getByLabel('Kind of offer').selectOption('multi');
  await page.getByLabel('Pieces together').fill('3');

  // 3 cost ₹84.00 now, so ₹84 is not an offer (negative).
  await page.getByLabel('Price for them (₹)').fill('84');
  await page.getByRole('button', { name: 'Save offer' }).click();
  await expect(page.getByText('The price for 3 must be below ₹84.00, what 3 cost now.')).toBeVisible();

  await page.getByLabel('Price for them (₹)').fill('75');
  await page.getByRole('button', { name: 'Save offer' }).click();
  await expect(page.getByText(`${offer} saved.`)).toBeVisible();
  const row = page.locator('tr', { hasText: offer });
  await expect(row).toContainText('3 for ₹75.00');
  await expect(row).toContainText('On');

  // 7 packets: two sets of 3 at ₹75 and one at ₹28.
  const quote = await ok(await api.post('/api/retail/sales/quote', { data: { lines: [{ productId: product.id, quantity: 7 }] } }));
  expect(quote.total).toBe(178);
  expect(quote.lines[0].offerName).toBe(offer);
  expect(quote.lines[0].offerSaving).toBe(18);

  await row.getByRole('button', { name: `Change ${offer}` }).click();
  await page.getByLabel('Offer is on').uncheck();
  await page.getByRole('button', { name: 'Save offer' }).click();
  await expect(page.locator('tr', { hasText: offer })).toContainText('Off');
  const after = await ok(await api.post('/api/retail/sales/quote', { data: { lines: [{ productId: product.id, quantity: 7 }] } }));
  expect(after.total).toBe(196);
});
