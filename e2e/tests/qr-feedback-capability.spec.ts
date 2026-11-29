import { test, expect } from '@playwright/test';
import { signIn } from './support/pos';

const QR_OFF = 'QR ordering is not in your plan. Ask your provider to switch it on.';
const FEEDBACK_OFF = 'Feedback is not in your plan. Ask your provider to switch it on.';

// C7e: QR ordering and feedback are behind the capability check. The default business has both;
// switching a business off needs the platform screens (C9b), so the off cases answer the 403 in the browser.
test('C7e business with QR ordering opens the QR sheet with the switch', async ({ page }) => {
  await signIn(page);
  await page.goto('/admin/tables/qr');
  await expect(page.getByRole('heading', { name: 'Table QR codes', exact: true })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Guests can order from the QR code' })).toBeVisible();
  await expect(page.getByText(QR_OFF)).toHaveCount(0);
});

test('C7e QR ordering switched off: the QR sheet shows the message and no switch', async ({ page }) => {
  await signIn(page);
  await page.route((url) => url.pathname === '/api/admin/tables/qr', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: QR_OFF, capability: 'qr-ordering' }) }));
  await page.goto('/admin/tables/qr');
  await expect(page.getByText(QR_OFF)).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Guests can order from the QR code' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('C7e business with feedback opens Guest feedback with the CSV download', async ({ page }) => {
  await signIn(page);
  await page.goto('/admin/feedback');
  await expect(page.getByRole('heading', { name: 'Guest feedback', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download (CSV)' })).toBeVisible();
  await expect(page.getByText(FEEDBACK_OFF)).toHaveCount(0);
});

test('C7e feedback switched off: Guest feedback shows the message and no CSV download', async ({ page }) => {
  await signIn(page);
  await page.route((url) => url.pathname === '/api/admin/feedback', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: FEEDBACK_OFF, capability: 'feedback' }) }));
  await page.goto('/admin/feedback');
  await expect(page.getByText(FEEDBACK_OFF)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download (CSV)' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});
