import { test, expect } from '@playwright/test';

// WIN2a (22 Dec 2026): the first-start page of a Windows shop PC does not exist on any other server. The page itself is
// tested on a real Windows shop PC install (windows/tests) and in ShopSetupPage.test.jsx.
test('WIN2a neg: /setup on this server goes to sign in and makes nothing', async ({ page }) => {
  await page.goto('/setup');
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get('/api/setup')).status()).toBe(404);
  const res = await page.request.post('/api/setup', { data: {
    restaurantName: 'Nobody', outletType: 'grocery', ownerName: 'Nobody', ownerEmail: 'nobody@example.com', ownerPassword: 'Shop#12345',
  } });
  expect(res.status()).toBe(404);
});
