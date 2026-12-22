import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// RTL08c (Mahesh, 15 Dec 2026): the owner finds a paid grocery bill by its number on the Returns screen and takes
// goods back; the stock comes back in and the same goods can't come back twice.
test('RTL08c owner takes a return from a paid bill and the stock comes back', async ({ page }) => {
  const id = uid();
  const name = `Rtl Back ${id}`;
  const api = await ownerApi();
  const product = await ok(await api.post('/api/retail/products', { data: { name, gstRate: 5, hsn: '3401', mrp: 40, sellingPrice: 40, unit: 'pack' } }));
  const bill = await ok(await api.post('/api/retail/sales', { data: { lines: [{ productId: product.id, quantity: 3 }], cash: 500 } }));
  const before = (await ok(await api.get(`/api/retail/stock?q=${encodeURIComponent(name)}`)))[0].onHand;

  await signIn(page);
  await page.goto('/retail/returns');
  await page.getByRole('button', { name: 'Take a return' }).click({ timeout: 5000 });
  await page.getByLabel('Bill number').fill(String(bill.number));
  await page.getByRole('button', { name: 'Find bill' }).click();
  // GAP02b: the bill line shows the printed number, like INV/26-27/5.
  expect(bill.billNo).toMatch(/^[A-Z0-9]{1,3}\/\d{2}-\d{2}\/\d+$/);
  await expect(page.getByTestId('retail-return-bill')).toContainText(`Bill ${bill.billNo},`, { timeout: 5000 });
  // A cash bill has no UPI or khata to give back.
  await expect(page.getByLabel('UPI', { exact: true })).toHaveCount(0);
  await page.getByLabel(`Quantity of ${name} that came back`).fill('4');
  await page.getByLabel('Reason').fill('Damaged pack');
  await page.getByRole('button', { name: 'Save return' }).click();
  // More than was sold is refused before anything is sent (negative).
  await expect(page.getByRole('alert')).toContainText(`${name}: only 3 can still come back.`);
  await page.getByLabel(`Quantity of ${name} that came back`).fill('2');
  await expect(page.getByTestId('retail-return-about')).toContainText('₹80.00');
  await page.getByRole('button', { name: 'Save return' }).click();
  await expect(page.getByText(`Bill ${bill.number}: give ₹80.00 back in cash.`)).toBeVisible({ timeout: 5000 });
  await expect(page.locator('tr', { hasText: 'Damaged pack' }).first()).toContainText('₹80.00', { timeout: 5000 });

  const after = (await ok(await api.get(`/api/retail/stock?q=${encodeURIComponent(name)}`)))[0].onHand;
  expect(after).toBe(before + 2);

  // The same two packs can't come back again: only one is left (negative).
  const again = await api.post(`/api/retail/returns/bill/${bill.number}`, { data: { lines: [{ position: 1, quantity: 2 }], refund: 'cash', reason: 'Again' } });
  expect(again.status()).toBe(400);
  expect((await again.json()).message).toContain(`only 1 of ${name} can still be returned.`);
});
