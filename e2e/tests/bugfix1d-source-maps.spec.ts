import { test, expect } from '@playwright/test';

test('hidden source maps: /assets/*.map returns 404 and bundles expose no sourceMappingURL', async ({ page, request }) => {
  let assetUrl = '';
  page.on('response', (res) => {
    if (res.url().includes('/assets/index-') && res.url().endsWith('.js')) assetUrl = res.url();
  });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(assetUrl).toMatch(/\/assets\/index-.*\.js$/);

  const jsRes = await request.get(assetUrl);
  expect(jsRes.status()).toBe(200);
  expect(await jsRes.text()).not.toContain('sourceMappingURL');

  const mapRes = await request.get(`${assetUrl}.map`);
  expect(mapRes.status()).toBe(404);

  const missingMapRes = await request.get('/assets/nonexistent.map');
  expect(missingMapRes.status()).toBe(404);
});
