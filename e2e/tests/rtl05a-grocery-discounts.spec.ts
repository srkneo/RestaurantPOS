import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// RTL05a (Mahesh, 15 Dec 2026): the owner adds a counter discount, switches it off, and cashiers no longer get it.
test('RTL05a owner adds a grocery discount and switches it off', async ({ page }) => {
  const name = `Rtl Staff ${uid()}`;

  await signIn(page);
  await page.goto('/retail/discounts');
  await page.getByRole('button', { name: 'Add discount' }).click({ timeout: 5000 });
  await page.getByLabel('Discount name').fill(name);
  await page.getByLabel('Discount (%)').fill('95');
  await page.getByRole('button', { name: 'Save discount' }).click();
  // More than 90% is refused before anything is sent (negative).
  await expect(page.getByRole('alert')).toContainText('A discount must be more than 0% and at most 90%.');
  await page.getByLabel('Discount (%)').fill('10');
  await page.getByLabel('Largest discount (₹)').fill('250');
  await page.getByRole('button', { name: 'Save discount' }).click();
  await expect(page.getByText(`${name} saved.`)).toBeVisible({ timeout: 5000 });
  const row = page.locator('tr', { hasText: name });
  await expect(row).toContainText('10%');
  await expect(row).toContainText('₹250.00');
  await expect(row).toContainText('On');

  const api = await ownerApi();
  const active = await ok(await api.get('/api/retail/discounts'));
  expect(active.some((d: { name: string }) => d.name === name)).toBe(true);

  await row.getByRole('button', { name: `Change ${name}` }).click();
  await page.getByLabel('Cashiers can use it').uncheck();
  await page.getByRole('button', { name: 'Save discount' }).click();
  await expect(row).toContainText('Off', { timeout: 5000 });
  const after = await ok(await api.get('/api/retail/discounts'));
  expect(after.some((d: { name: string }) => d.name === name)).toBe(false);

  // The server refuses more than 90% too (negative).
  const res = await api.post('/api/retail/discounts', { data: { name: `Rtl Bad ${uid()}`, percent: 95 } });
  expect(res.status()).toBe(400);
  expect((await res.json()).message).toBe('The discount must be more than 0% and at most 90%.');
});
