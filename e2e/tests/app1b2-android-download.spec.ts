import { test, expect } from '@playwright/test';
import { signIn } from './support/pos';

// APP1b2: the E2E server has no Android app, so GET /api/app/android is 404 and the About page shows no download link.
// With an app on the server (answered in the browser) the About page shows the link and the app's version.
test('APP1b2 no app on the server: /api/app/android is 404 and About has no Android app link', async ({ page }) => {
  const res = await page.request.get('/api/app/android');
  expect(res.status(), await res.text()).toBe(404);
  await signIn(page);
  await page.goto('/about');
  await expect(page.getByRole('heading', { name: 'About', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Android app' })).toHaveCount(0);
});

test('APP1b2 app on the server: About shows the Android app link with its version', async ({ page }) => {
  await page.route((url) => url.pathname === '/api/app/android', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: '9.9.9', url: '/app/allinone-pos.apk' }) }));
  await signIn(page);
  await page.goto('/about');
  await expect(page.getByRole('link', { name: 'Android app' })).toBeVisible();
  await expect(page.getByText('v9.9.9', { exact: true })).toBeVisible();
});
