import { test, expect, type Page } from '@playwright/test';
import { signIn } from './support/pos';

const OFF = 'This feature is not in your plan. Ask your provider to switch it on.';

// FIX6: the menus must match the features the server allows (C6/C8). Loyalty guests (/customers) belongs to loyalty.
// Switching a feature off needs the platform (the E2E server has no platform account), so the off case answers the list in the browser.
const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' });

async function limitTo(page: Page, capabilities: string[]) {
  await page.route((url) => url.pathname === '/api/me/capabilities', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ capabilities }) }));
}

test('FIX6 loyalty switched off: no Loyalty guests in the Orders menu, the address shows not in your plan', async ({ page }) => {
  await limitTo(page, ['tables', 'tokens', 'kitchen-screen', 'stock', 'reservations', 'expenses']);
  await signIn(page);
  await page.goto('/orders');
  await mainNav(page).getByRole('button', { name: 'Orders', exact: true }).click();
  await expect(mainNav(page).getByRole('link', { name: 'Reservations', exact: true })).toBeVisible();
  await expect(mainNav(page).getByRole('link', { name: 'Loyalty guests', exact: true })).toHaveCount(0);
  await page.goto('/customers');
  await expect(page.getByText(OFF)).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await page.goto('/pos');
  await expect(page.getByText(OFF)).toHaveCount(0);
});

test('FIX6 loyalty on: Loyalty guests is in the Orders menu and opens the page', async ({ page }) => {
  await signIn(page);
  const res = await page.request.get('/api/me/capabilities');
  expect(res.status()).toBe(200);
  expect((await res.json()).capabilities).toContain('loyalty');
  await page.goto('/orders');
  await mainNav(page).getByRole('button', { name: 'Orders', exact: true }).click();
  await mainNav(page).getByRole('link', { name: 'Loyalty guests', exact: true }).click();
  await expect(page).toHaveURL(/\/customers$/);
  await expect(page.getByText(OFF)).toHaveCount(0);
});

test('FIX6 the footer says AllInOne POS even when an old product name is saved', async ({ page }) => {
  await page.route((url) => url.pathname === '/api/about', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, productName: 'RestaurantPOS' } });
  });
  await signIn(page);
  await page.goto('/orders');
  const footer = page.locator('footer').filter({ has: page.getByRole('link', { name: 'About' }) });
  await expect(footer).toContainText('AllInOne POS');
  await expect(footer).not.toContainText('RestaurantPOS');
});
