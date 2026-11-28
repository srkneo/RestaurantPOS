import { test, expect } from '@playwright/test';
import { signIn } from './support/pos';

const OFF = 'Reservations is not in your plan. Ask your provider to switch it on.';

// C7a: reservations are behind the capability check. The default business has the feature;
// switching a business off needs the platform screens (C9b), so the off case answers the 403 in the browser.
test('C7a business with reservations opens the page with the New reservation button', async ({ page }) => {
  await signIn(page);
  await page.goto('/reservations');
  await expect(page.getByRole('heading', { name: 'Reservations' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New reservation' })).toBeVisible();
  await expect(page.getByText(OFF)).toHaveCount(0);
});

test('C7a reservations switched off: the page shows the message and no booking button', async ({ page }) => {
  await signIn(page);
  await page.route((url) => url.pathname === '/api/reservations', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: OFF, capability: 'reservations' }) }));
  await page.goto('/reservations');
  await expect(page.getByText(OFF)).toBeVisible();
  await expect(page.getByRole('button', { name: 'New reservation' })).toHaveCount(0);
  await expect(page.getByText('No reservations for this day.')).toHaveCount(0);
});
