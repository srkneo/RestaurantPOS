import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid, uniquePhone } from './support/pos';

// RTL08e (Mahesh, 15 Dec 2026): at the counter the cashier picks a khata customer the owner added, takes part in cash
// and puts the rest on khata. Going past the customer's limit is refused on the screen and by the server.
test('RTL08e cashier puts the rest of a bill on khata at the counter', async ({ page }) => {
  const id = uid();
  // A name that sorts first, so the customer is in the counter list however many test customers exist.
  const name = `0 Rtl Counter ${id}`;
  const phone = uniquePhone();
  const barcode = `E2E-K${id}`.toUpperCase();
  const api = await ownerApi();
  const product = await ok(await api.post('/api/retail/products', { data: { name: `Rtl Khata Atta ${id}`, gstRate: 5, hsn: '1101', mrp: 310, sellingPrice: 289, unit: 'pack', barcodes: [barcode] } }));
  const customer = await ok(await api.post('/api/retail/khata/customers', { data: { name, phone, creditLimit: 400 } }));
  expect(customer).toMatchObject({ name, balance: 0, available: 400 });

  await signIn(page);
  await page.goto('/retail/billing');
  const box = page.getByLabel('Scan barcode or type code or name');
  await expect(box).toBeVisible({ timeout: 5000 });
  await box.fill(barcode);
  await box.press('Enter');
  await box.fill(barcode);
  await box.press('Enter');
  await expect(page.getByTestId('retail-total')).toHaveText('₹578.00');

  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByLabel('Khata customer').selectOption({ label: `${name} (can take ₹400.00)` });

  // More than the limit is refused on the screen (negative).
  await page.getByLabel('On khata').fill('500');
  await expect(page.getByTestId('retail-pay-check')).toHaveText('This customer can take only ₹400.00 more on khata.');

  await page.getByLabel('Cash').fill('178');
  await page.getByRole('button', { name: 'Rest on khata' }).click();
  await expect(page.getByLabel('On khata')).toHaveValue('400');
  await expect(page.getByTestId('retail-pay-check')).toHaveText('Give back ₹0.00');
  await page.getByRole('button', { name: 'Save bill' }).click();
  const receipt = page.getByTestId('retail-receipt');
  await expect(receipt).toBeVisible({ timeout: 5000 });
  await expect(receipt).toContainText('On khata');
  await expect(receipt).toContainText('₹400.00');

  const after = (await ok(await api.get(`/api/retail/khata/customers?q=${encodeURIComponent(name)}`)))[0];
  expect(after).toMatchObject({ id: customer.id, balance: 400, available: 0 });

  // The server refuses a khata bill past the limit too (negative).
  const over = await api.post('/api/retail/sales', { data: { lines: [{ productId: product.id, quantity: 1 }], khata: 289, customerId: customer.id } });
  expect(over.status()).toBe(400);
  expect((await over.json()).message).toBe(`${name} can take ₹0.00 more on khata. Take the rest in cash or UPI.`);

  // Stop the test customer so the counter list stays short for later runs.
  await ok(await api.put(`/api/retail/khata/customers/${customer.id}`, { data: { name, phone, creditLimit: 400, isActive: false } }));
});
