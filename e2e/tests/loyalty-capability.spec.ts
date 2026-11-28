import { test, expect } from '@playwright/test';
import { signIn } from './support/pos';

const OFF = 'Loyalty is not in your plan. Ask your provider to switch it on.';

// C7b: loyalty is behind the capability check. The default business has the feature;
// switching a business off needs the platform screens (C9b), so the off case answers the 403 in the browser.
test('C7b business with loyalty opens Loyalty guests with the Add guest button', async ({ page }) => {
  await signIn(page);
  await page.goto('/customers');
  await expect(page.getByRole('heading', { name: 'Loyalty guests' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add guest' })).toBeVisible();
  await expect(page.getByText(OFF)).toHaveCount(0);
});

test('C7b loyalty switched off: the page shows the message and no Add guest button', async ({ page }) => {
  await signIn(page);
  await page.route((url) => url.pathname === '/api/customers' || url.pathname === '/api/customers/settings', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: OFF, capability: 'loyalty' }) }));
  await page.goto('/customers');
  await expect(page.getByText(OFF)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add guest' })).toHaveCount(0);
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Loyalty points' })).toHaveCount(0);
});
