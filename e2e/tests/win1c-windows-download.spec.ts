import { test, expect } from '@playwright/test';
import { signIn } from './support/pos';

// WIN1c (22 Dec 2026): the Windows app on the About page. The test server has no installers, so the list is played here.
test('WIN1c: About offers both Windows apps, the restaurant one first for a food business', async ({ page }) => {
  await page.route('**/api/app/windows', (route) => route.fulfill({ json: {
    version: '3.2.1',
    installers: ['grocery', 'restaurant'].map((edition) => ({
      edition, shop: false, sha256: 'a'.repeat(64), size: 37145192,
      url: `/app/windows/AllInOnePOS-${edition === 'grocery' ? 'Grocery' : 'Restaurant'}-Setup-3.2.1.exe`,
    })),
  } }));
  await signIn(page);
  await page.goto('/about');
  const links = page.getByTestId('windows-app-links').getByRole('link', { name: /^AllInOne POS/ });
  await expect(links).toHaveText(['AllInOne POS Restaurant (35 MB)', 'AllInOne POS Grocery (35 MB)']);
  await expect(links.first()).toHaveAttribute('href', '/app/windows/AllInOnePOS-Restaurant-Setup-3.2.1.exe');
});

test('WIN1c neg: without installers on the server About shows no Windows app', async ({ page }) => {
  await signIn(page);
  const answer = page.waitForResponse('**/api/app/windows');
  await page.goto('/about');
  expect((await answer).status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('windows-app-links')).toHaveCount(0);
});
