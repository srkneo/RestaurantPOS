import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// RTL11c (Mahesh, 15 Dec 2026): with "buy 2 get 1" on a soap, two soaps cost full price, the third comes off the bill
// by itself, and the printed bill shows the offer. A second offer on the same soap is refused.
test('RTL11c cashier sees the offer come off the bill at the counter', async ({ page }) => {
  const id = uid();
  const barcode = `E2E-O${id}`.toUpperCase();
  const offerName = `Buy 2 get 1 ${id}`;
  const api = await ownerApi();
  const product = await ok(await api.post('/api/retail/products', { data: { name: `Rtl Offer Soap ${id}`, gstRate: 18, hsn: '3401', mrp: 40, sellingPrice: 35, unit: 'piece', barcodes: [barcode] } }));
  const offer = await ok(await api.post('/api/retail/offers', { data: { name: offerName, kind: 'buyget', productId: product.id, buy: 2, free: 1 } }));

  await signIn(page);
  await page.goto('/retail/billing');
  const box = page.getByLabel('Scan barcode or type code or name');
  await expect(box).toBeVisible({ timeout: 5000 });
  await box.fill(`2*${barcode}`);
  await box.press('Enter');
  await expect(page.getByTestId('retail-total')).toHaveText('₹70.00');
  await expect(page.getByTestId(`retail-offer-tag-${product.id}`)).toHaveCount(0);

  await box.fill(barcode);
  await box.press('Enter');
  await expect(page.getByTestId(`retail-offer-tag-${product.id}`)).toHaveText(`${offerName}: you save ₹35.00`);
  await expect(page.getByTestId('retail-total')).toHaveText('₹70.00');

  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByLabel('Cash').fill('100');
  await page.getByRole('button', { name: 'Save bill' }).click();
  const receipt = page.getByTestId('retail-receipt');
  await expect(receipt).toBeVisible({ timeout: 5000 });
  await expect(receipt).toContainText(`Offer ${offerName}: -35.00`);

  // One offer on a product at a time (negative), then the test offer is switched off.
  const second = await api.post('/api/retail/offers', { data: { name: `3 for 90 ${id}`, kind: 'multi', productId: product.id, buy: 3, price: 90 } });
  expect(second.status()).toBe(409);
  await ok(await api.put(`/api/retail/offers/${offer.id}`, { data: { name: offerName, kind: 'buyget', productId: product.id, buy: 2, free: 1, isActive: false } }));
});
