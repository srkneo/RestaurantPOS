import { test, expect } from '@playwright/test';

// v2.0: public pricing page, reached from the sign-in page, leads to the free trial.
test('P1 the sign-in page links to the pricing page, which shows both price tiers and starts the trial', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'See prices and features' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Simple pricing, no hidden charges' })).toBeVisible();
  // SUB1 (on purpose): two price tiers.
  await expect(page.getByRole('heading', { level: 2, name: 'Full restaurant' })).toBeVisible();
  // LCH1bbb: exact, because the launch offer line (LCH1b) also has "₹... a month" in its sentence.
  await expect(page.getByText('₹500 a month', { exact: true })).toBeVisible();
  await expect(page.getByText('or ₹5,000 a year')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Shops and counters' })).toBeVisible();
  // PRICE1 (on purpose): shops 300 / 3,000.
  await expect(page.getByText('₹300 a month', { exact: true })).toBeVisible();
  await expect(page.getByText('or ₹3,000 a year')).toBeVisible();
  await expect(page.getByText('₹1,000 a month')).toHaveCount(0);
  await page.getByRole('link', { name: 'Start free trial' }).click();
  await expect(page.getByRole('heading', { name: 'Start your free trial' })).toBeVisible();
});
