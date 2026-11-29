import { test, expect, type Page } from '@playwright/test';
import { signIn } from './support/pos';

const OFF = 'This feature is not in your plan. Ask your provider to switch it on.';

// C8: the app asks GET /api/me/capabilities and hides the menus and pages the business does not have.
// The default business has every feature; switching one off needs the platform screens (C9b), so the off cases answer the list in the browser.
const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' });

async function limitTo(page: Page, capabilities: string[]) {
  await page.route((url) => url.pathname === '/api/me/capabilities', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ capabilities }) }));
}

test('C8 the default business gets every feature and opens the Stock page', async ({ page }) => {
  await signIn(page);
  const res = await page.request.get('/api/me/capabilities');
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.capabilities).toContain('stock');
  expect(body.capabilities).toContain('tables');
  await page.goto('/stock');
  await expect(page.getByRole('heading', { name: 'Stock', exact: true })).toBeVisible();
  await expect(page.getByText(OFF)).toHaveCount(0);
  await mainNav(page).getByRole('button', { name: 'Menu & stock', exact: true }).click();
  await expect(mainNav(page).getByRole('link', { name: 'Stock', exact: true })).toBeVisible();
});

test('C8 stock switched off: no Stock in the menu, and the Stock address shows not in your plan', async ({ page }) => {
  await limitTo(page, ['tables', 'tokens', 'kitchen-screen']);
  await signIn(page);
  await page.goto('/admin/menu');
  await mainNav(page).getByRole('button', { name: 'Menu & stock', exact: true }).click();
  await expect(mainNav(page).getByRole('link', { name: 'Tables', exact: true })).toBeVisible();
  await expect(mainNav(page).getByRole('link', { name: 'Stock', exact: true })).toHaveCount(0);
  await page.goto('/stock');
  await expect(page.getByText(OFF)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Stock', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('C8 reservations and expenses switched off: gone from the Orders menu, the address is refused, the POS still opens', async ({ page }) => {
  await limitTo(page, ['tables', 'tokens', 'kitchen-screen', 'stock', 'loyalty']);
  await signIn(page);
  await page.goto('/orders');
  await mainNav(page).getByRole('button', { name: 'Orders', exact: true }).click();
  await expect(mainNav(page).getByRole('link', { name: 'Loyalty guests', exact: true })).toBeVisible();
  await expect(mainNav(page).getByRole('link', { name: 'Reservations', exact: true })).toHaveCount(0);
  await page.goto('/reservations');
  await expect(page.getByText(OFF)).toBeVisible();
  await page.goto('/pos');
  await expect(page.getByText(OFF)).toHaveCount(0);
});
