import { test, expect } from '@playwright/test';

// v2.0: draft terms of service and privacy policy, open to everyone and linked from the signup page.
test('L1 signup links to the terms and privacy pages, which open without signing in', async ({ page }) => {
  await page.goto('/signup');
  await expect(page.getByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', '/terms');
  await expect(page.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');

  await page.goto('/terms');
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeVisible();
  await expect(page.getByRole('note')).toContainText('Draft for review');

  await page.goto('/privacy');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
});

test('LEGAL1 the terms open from the front page and read well on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('link', { name: 'Terms', exact: true }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Honest records' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'an issued bill cannot be deleted' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.goto('/pricing');
  await expect(page.getByText('Tax-safe records:', { exact: false })).toBeVisible();
});
