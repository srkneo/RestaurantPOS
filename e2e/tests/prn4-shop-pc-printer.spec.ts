import { test, expect } from '@playwright/test';
import { ownerApi, pageAs } from './support/pos';

// PRN4: the E2E server is the cloud edition, which has no printer on a shop PC (negative tests only).
test('PRN4 negative: the cloud has no shop PC printer route, no owner block and POST /api/print/raw answers 404', async ({ browser }) => {
  const api = await ownerApi();
  const raw = await api.post('/api/print/raw', { data: { kind: 'test', data: 'G0A=' } });
  expect(raw.status()).toBe(404);
  const available = await api.get('/api/print/shop-printer');
  expect(available.ok()).toBeTruthy();
  expect((await available.json()).available).toBe(false);
  expect((await api.get('/api/admin/shop-printer')).status()).toBe(404);

  const page = await pageAs(browser);
  await page.goto('/printer');
  await expect(page.getByLabel('Print with')).toBeVisible();
  await expect(page.getByLabel('Print with').locator('option', { hasText: 'Printer on the shop PC' })).toHaveCount(0);
  await expect(page.getByTestId('shop-printer-settings')).toHaveCount(0);
  await page.close();
});
