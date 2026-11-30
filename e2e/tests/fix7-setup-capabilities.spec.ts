import { test, expect, type Page } from '@playwright/test';
import { signIn } from './support/pos';

// FIX7: setup steps and settings of switched-off features are hidden, from the same list as the menus (C8).
// Switching a feature off needs the platform (the E2E server has no platform account), so the off cases answer the list in the browser.
async function limitTo(page: Page, capabilities: string[]) {
  await page.route((url) => url.pathname === '/api/me/capabilities', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ capabilities }) }));
}

test('FIX7 business without tables and tokens: no Tables or QR ordering step and no first token setting', async ({ page }) => {
  await limitTo(page, ['kitchen-screen', 'stock', 'sell-by-weight', 'simple-counter', 'expenses']);
  await signIn(page);
  await page.goto('/admin/setup');
  await expect(page.getByRole('listitem', { name: 'Store details', exact: true })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Tables', exact: true })).toHaveCount(0);
  await expect(page.getByRole('listitem', { name: 'QR ordering', exact: true })).toHaveCount(0);
  await page.goto('/admin/settings');
  await expect(page.getByLabel('Time zone')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Business day', exact: true })).toBeVisible();
  await expect(page.getByLabel('First token of the day')).toHaveCount(0);
});

test('FIX7 tables on and QR ordering off: the Tables step stays, QR ordering is hidden', async ({ page }) => {
  await limitTo(page, ['tables', 'tokens', 'kitchen-screen', 'stock']);
  await signIn(page);
  await page.goto('/admin/setup');
  await expect(page.getByRole('listitem', { name: 'Tables', exact: true })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'QR ordering', exact: true })).toHaveCount(0);
});

test('FIX7 a restaurant still sees the Tables and QR ordering steps and the first token setting', async ({ page }) => {
  await signIn(page);
  const res = await page.request.get('/api/me/capabilities');
  expect(res.status()).toBe(200);
  const list = (await res.json()).capabilities;
  expect(list).toContain('tables');
  expect(list).toContain('qr-ordering');
  expect(list).toContain('tokens');
  await page.goto('/admin/setup');
  await expect(page.getByRole('listitem', { name: 'Tables', exact: true })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'QR ordering', exact: true })).toBeVisible();
  await page.goto('/admin/settings');
  await expect(page.getByRole('heading', { name: 'Tokens and business day', exact: true })).toBeVisible();
  await expect(page.getByLabel('First token of the day')).toBeVisible();
});
