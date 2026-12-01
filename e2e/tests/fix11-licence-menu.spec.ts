import { test, expect, type Page } from '@playwright/test';
import { signIn } from './support/pos';

// FIX11: Licence is in the Admin menu only on a shop PC. The E2E server is a cloud server (no Licence:Required), so its real
// status says required false. The shop PC case answers GET /api/licence/status in the browser (like FIX6 answers the capability list).
const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' });

async function openAdmin(page: Page) {
  await page.goto('/orders');
  await mainNav(page).getByRole('button', { name: 'Admin', exact: true }).click();
  await expect(mainNav(page).getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
}

test('FIX11 cloud owner: the Admin menu has no Licence', async ({ page }) => {
  await signIn(page);
  const res = await page.request.get('/api/licence/status');
  expect(res.status()).toBe(200);
  expect((await res.json()).required).toBe(false);
  await openAdmin(page);
  await expect(mainNav(page).getByRole('link', { name: 'Activity log', exact: true })).toBeVisible();
  await expect(mainNav(page).getByRole('link', { name: 'Licence', exact: true })).toHaveCount(0);
});

test('FIX11 cloud owner typing /admin/licence lands on the start page', async ({ page }) => {
  await signIn(page);
  await page.goto('/admin/licence');
  await expect(page).toHaveURL(/\/pos$/);
  await expect(page.getByText('This server needs no licence.')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Shop licence' })).toHaveCount(0);
});

test('FIX11 shop PC owner: Admin > Licence opens the licence page', async ({ page }) => {
  await page.route((url) => url.pathname === '/api/licence/status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        state: 'Active', locked: false, customer: 'Fix11 Shop PC', plan: null, leaseUntil: null, paidUntil: null,
        message: 'Licence active.', required: true,
      }),
    }));
  await signIn(page);
  await openAdmin(page);
  await mainNav(page).getByRole('link', { name: 'Licence', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/licence$/);
  await expect(page.getByRole('heading', { name: 'Shop licence' })).toBeVisible();
  await expect(page.getByText('Fix11 Shop PC')).toBeVisible();
});
