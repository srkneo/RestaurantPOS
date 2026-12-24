import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, STAFF_PASSWORD, addStaff, ok, pageAs, signIn } from './support/pos';
import { newBusiness } from './support/biz';
import { groceryShop } from './support/grocery';

// SCAN1 (24 Dec 2026): the page that tells whether a barcode scanner works.
test('SCAN1 a cashier tests the scanner: good, without Enter, and the way to the counter', async ({ browser }) => {
  const shop = await groceryShop('Scanner Shop');
  const cashier = await addStaff(shop.api, 'cashier', 'E2E Scanner Cashier');
  const page = await pageAs(browser, cashier.email, STAFF_PASSWORD);
  await page.goto('/retail/scanner');
  await expect(page.getByRole('heading', { level: 1, name: 'Barcode scanner' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByLabel('Click here, then scan any pack')).toBeFocused();
  const result = page.getByTestId('scanner-result');

  await page.keyboard.type('8901000000019', { delay: 5 });
  await page.keyboard.press('Enter');
  await expect(result).toContainText('It read: 8901000000019');
  await expect(result).toContainText('Your product: ');

  // Negative: no Enter at the end.
  await page.keyboard.type('8901000000019', { delay: 5 });
  await expect(result).toContainText('The scanner does not press Enter');
  await expect(page.getByRole('link', { name: 'Open the counter' })).toHaveCount(0);

  await page.keyboard.type('8901000000019', { delay: 5 });
  await page.keyboard.press('Enter');
  await page.getByRole('link', { name: 'Open the counter' }).click();
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeVisible();
  await page.context().close();
});

test('SCAN1 negative: a restaurant without grocery billing has no scanner page', async ({ page }) => {
  const biz = await newBusiness('E2E No Scanner', { type: 'restaurant' });
  await ok(await biz.api.get('/api/auth/me'));
  await signIn(page, biz.email, OWNER_PASSWORD);
  await page.goto('/retail/scanner');
  await expect(page.getByLabel('Click here, then scan any pack')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByText('Barcode scanner')).toHaveCount(0);
});
