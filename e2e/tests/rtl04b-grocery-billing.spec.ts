import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// RTL04b (Mahesh, 15 Dec 2026): the cashier scans a packet twice and types a loose quantity, holds the bill, opens it
// again and takes cash. The printed bill shows what the customer saved on MRP.
test('RTL04b grocery bill: scan, loose quantity, hold, resume and pay cash', async ({ page }) => {
  const id = uid();
  const atta = `Rtl Bill Atta ${id}`;
  const sugar = `Rtl Bill Sugar ${id}`;
  const barcode = `E2E-B${id}`.toUpperCase();
  const loose = `S${id}`.toUpperCase();
  const api = await ownerApi();
  await ok(await api.post('/api/retail/products', { data: { name: atta, gstRate: 5, hsn: '1101', mrp: 310, sellingPrice: 289, unit: 'pack', barcodes: [barcode] } }));
  await ok(await api.post('/api/retail/products', { data: { name: sugar, shortCode: loose, gstRate: 5, hsn: '1701', mrp: 60, sellingPrice: 56, unit: 'kg' } }));

  await signIn(page);
  await page.goto('/retail/billing');
  const box = page.getByLabel('Scan barcode or type code or name');
  await expect(box).toBeVisible({ timeout: 5000 });

  // A scanner types the code and presses Enter; the same packet again adds to its line.
  await box.fill(barcode);
  await box.press('Enter');
  await expect(page.getByLabel(`Quantity of ${atta}`)).toHaveValue('1');
  await box.fill(barcode);
  await box.press('Enter');
  await expect(page.getByLabel(`Quantity of ${atta}`)).toHaveValue('2');
  await box.fill(`0.5*${loose.toLowerCase()}`);
  await box.press('Enter');
  await expect(page.getByLabel(`Quantity of ${sugar}`)).toHaveValue('0.5');
  await expect(page.getByTestId('retail-total')).toHaveText('₹606.00');
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹44.00');

  // An unknown code adds nothing (negative).
  await box.fill(`NOPE-${id}`);
  await box.press('Enter');
  await expect(page.getByRole('alert')).toContainText(`Nothing found for NOPE-${id}.`);

  // Hold the bill for the next customer, then open it again.
  await page.getByRole('button', { name: 'Hold bill' }).click();
  const toast = page.getByText(/^Bill held as .+\.$/);
  await expect(toast).toBeVisible({ timeout: 5000 });
  const holdName = ((await toast.textContent()) ?? '').replace(/^Bill held as /, '').replace(/\.$/, '');
  await expect(page.getByText('Scan the first item to start the bill.')).toBeVisible();
  await page.getByRole('button', { name: /^Held bills \(\d+\)$/ }).click();
  const held = page.locator('li', { hasText: `${holdName}: 2 items, ₹606.00` }).first();
  await held.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByLabel(`Quantity of ${atta}`)).toHaveValue('2');
  await expect(page.getByText('Held bill opened')).toBeVisible();

  // UPI above the bill is refused, then cash with change is taken.
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByLabel('UPI').fill('700');
  await expect(page.getByTestId('retail-pay-check')).toHaveText('UPI cannot be more than the bill.');
  await page.getByLabel('UPI').fill('');
  await page.getByLabel('Cash').fill('1000');
  await expect(page.getByTestId('retail-pay-check')).toHaveText('Give back ₹394.00');
  await page.getByRole('button', { name: 'Save bill' }).click();
  const receipt = page.getByTestId('retail-receipt');
  await expect(receipt).toBeVisible({ timeout: 5000 });
  await expect(receipt).toContainText(atta);
  await expect(receipt).toContainText('0.500');
  await expect(page.getByTestId('retail-saved')).toContainText('You saved ₹44.00');

  // The server refuses UPI above the bill too (negative).
  const products = await ok(await api.get(`/api/retail/products/code/${barcode}`));
  const res = await api.post('/api/retail/sales', { data: { lines: [{ productId: products.id, quantity: 1 }], upi: 5000 } });
  expect(res.status()).toBe(400);
  expect((await res.json()).message).toBe('The UPI amount cannot be more than the bill.');
});
