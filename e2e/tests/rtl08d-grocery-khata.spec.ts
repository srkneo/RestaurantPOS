import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid, uniquePhone } from './support/pos';

// RTL08d (Mahesh, 15 Dec 2026): the owner adds a khata customer with a limit on the Khata screen; a bill goes partly
// on khata, the customer pays some back, and nobody can go past the limit.
test('RTL08d owner adds a khata customer, a bill goes on khata and a payment comes in', async ({ page }) => {
  const id = uid();
  const name = `Rtl Khata ${id}`;
  const phone = uniquePhone();
  const api = await ownerApi();
  const product = await ok(await api.post('/api/retail/products', { data: { name: `Rtl Soap ${id}`, gstRate: 5, hsn: '3401', mrp: 40, sellingPrice: 40, unit: 'pack' } }));

  await signIn(page);
  await page.goto('/retail/khata');
  await page.getByRole('button', { name: 'Add customer' }).click({ timeout: 5000 });
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Mobile (optional)').fill(phone);
  await dialog.getByLabel('Credit limit').fill('300');
  await dialog.getByRole('button', { name: 'Save customer' }).click();
  await expect(page.getByText(`${name} added to the khata.`)).toBeVisible({ timeout: 5000 });

  const customer = (await ok(await api.get(`/api/retail/khata/customers?q=${encodeURIComponent(name)}`)))[0];
  expect(customer).toMatchObject({ name, creditLimit: 300, balance: 0, available: 300 });

  // Five soaps are 200: 50 in cash and 150 on khata.
  const bill = await ok(await api.post('/api/retail/sales', { data: { lines: [{ productId: product.id, quantity: 5 }], cash: 50, khata: 150, customerId: customer.id } }));
  expect(bill).toMatchObject({ khata: 150, customerId: customer.id });
  // 200 more would pass the limit of 300 (negative).
  const over = await api.post('/api/retail/sales', { data: { lines: [{ productId: product.id, quantity: 5 }], khata: 200, customerId: customer.id } });
  expect(over.status()).toBe(400);
  expect((await over.json()).message).toBe(`${name} can take ₹150.00 more on khata. Take the rest in cash or UPI.`);

  await page.getByLabel('Name or mobile').fill(name);
  await page.getByRole('button', { name: 'Search' }).click();
  const row = page.locator('tr', { hasText: name });
  await expect(row).toContainText('₹150.00', { timeout: 5000 });
  await row.getByRole('button', { name: `Take payment from ${name}` }).click();
  await dialog.getByLabel('Amount paid').fill('100');
  await dialog.getByLabel('UPI').check();
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByText(`${name} paid ₹100.00 by UPI. Still owes ₹50.00.`)).toBeVisible({ timeout: 5000 });

  await row.getByRole('button', { name: `Open the khata of ${name}` }).click();
  await expect(dialog).toContainText(`Bill ${bill.number}`, { timeout: 5000 });
  await expect(dialog).toContainText('Paid by UPI');
  await dialog.getByRole('button', { name: 'Done' }).click();

  // Taking more than is owed is refused (negative).
  const tooMuch = await api.post(`/api/retail/khata/customers/${customer.id}/payments`, { data: { amount: 60, mode: 'cash' } });
  expect(tooMuch.status()).toBe(400);
  expect((await tooMuch.json()).message).toBe(`${name} owes ₹50.00. Take at most that.`);
});
