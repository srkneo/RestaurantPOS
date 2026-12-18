import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// EXP1b: the owner records milk bought with an expiry date and batch, sees it on the expiry list and throws it away.

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test('EXP1b bought with an expiry date shows on the expiry list and Waste takes it off the stock', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const name = `Exp milk ${id}`;
  const milk = await ok(await api.post('/api/stock', { data: { name, unit: 'l', quantity: 0, lowLevel: 0 } }));

  await signIn(page);
  await page.goto('/stock');
  await page.getByRole('button', { name: `Record for ${name}` }).click();
  await page.getByLabel('What happened').selectOption('Purchase');
  await page.getByLabel('Quantity (l)').fill('4');
  await page.getByLabel('Expiry date (optional)').fill(inDays(3));
  await page.getByLabel('Batch (optional)').fill(`B${id}`);
  await page.getByRole('button', { name: 'Save' }).click();

  const panel = page.getByTestId('stock-expiry');
  const line = panel.getByTestId('stock-expiry-line').filter({ hasText: name });
  await expect(line).toBeVisible();
  await expect(line).toContainText(`B${id}`);
  await expect(line).toContainText('4 l left');

  await line.getByRole('button', { name: 'Waste' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Waste' }).click();
  await expect(page.getByText(`${name}: 4 l recorded as waste.`)).toBeVisible();
  await expect(panel.getByTestId('stock-expiry-line').filter({ hasText: name })).toHaveCount(0);

  const list = await ok(await api.get('/api/stock'));
  expect(list.find((s: { id: number }) => s.id === milk.id).quantity).toBe(0);
});

test('EXP1b stock bought without an expiry date never shows on the list, and a past date is refused (negative)', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const name = `Exp oil ${id}`;
  const oil = await ok(await api.post('/api/stock', { data: { name, unit: 'l', quantity: 0, lowLevel: 0 } }));
  await ok(await api.post(`/api/stock/${oil.id}/moves`, { data: { kind: 'purchase', quantity: 2 } }));

  const past = await api.post(`/api/stock/${oil.id}/moves`, { data: { kind: 'purchase', quantity: 1, expiresOn: inDays(-3), batch: `P${id}` } });
  expect(past.status()).toBe(400);
  expect(await past.text()).toContain('already past');

  const expiry = await ok(await api.get('/api/stock/expiry?days=90'));
  const all = [...expiry.expired, ...expiry.expiring];
  expect(all.some((l: { stockItemId: number }) => l.stockItemId === oil.id)).toBe(false);

  await signIn(page);
  await page.goto('/stock');
  await expect(page.getByRole('button', { name: `Record for ${name}` })).toBeVisible();
  await expect(page.getByTestId('stock-expiry-line').filter({ hasText: name })).toHaveCount(0);
});
