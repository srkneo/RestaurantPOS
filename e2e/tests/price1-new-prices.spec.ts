import { test, expect } from '@playwright/test';

// PRICE1 (Mahesh, 12 Dec 2026): shops and counters Rs 300 a month or Rs 3,000 a year; full restaurant stays 500 / 5,000.
test('PRICE1 the pricing page shows the new shop price and the full restaurant price', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'See prices and features' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Shops and counters' })).toBeVisible();
  // LCH1bb: exact, because the launch offer line (LCH1b) also has "₹... a month" in its sentence.
  await expect(page.getByText('₹300 a month', { exact: true })).toBeVisible();
  await expect(page.getByText('or ₹3,000 a year')).toBeVisible();
  await expect(page.getByText(/Save ₹600/)).toBeVisible();
  await expect(page.getByText('₹500 a month', { exact: true })).toBeVisible();
  await expect(page.getByText('or ₹5,000 a year')).toBeVisible();
});

// PRICE2 (owner, 24 Dec 2026): the shop PC version by the year, with the setup once.
test('PRICE2 the pricing page shows what the shop PC costs', async ({ page }) => {
  await page.goto('/pricing');
  const card = page.getByTestId('price-shop-pc');
  await expect(card).toContainText('₹3,000 a year');
  await expect(card).toContainText('₹5,000 a year');
  await expect(card).toContainText('We come to your shop and set it up, once: ₹1,500');
  await expect(card).toContainText('not from home');
});

test('PRICE1 negative: the old shop price is gone from the pricing page', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'See prices and features' }).click();
  await expect(page.getByText('₹300 a month', { exact: true })).toBeVisible();
  await expect(page.getByText('₹200 a month')).toHaveCount(0);
  await expect(page.getByText('or ₹2,000 a year')).toHaveCount(0);
  await expect(page.getByText(/Save ₹400/)).toHaveCount(0);
});
