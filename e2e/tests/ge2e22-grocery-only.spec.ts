import { test, expect } from '@playwright/test';
import { signIn, OWNER_PASSWORD } from './support/pos';
import { groceryShop, total } from './support/grocery';

// GROCUI5 and GROCUI6 (22 Dec 2026): the list of products while typing at the grocery counter, and a grocery shop that shows
// nothing of the food part.
test('GSUG-01 a name opens the list; arrows and Enter put the marked product on the bill, without the mouse', async ({ page }) => {
  const shop = await groceryShop('Suggest Kirana');
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/billing');
  const box = page.getByLabel('Scan barcode or type code or name');
  await expect(box).toBeFocused();
  await page.keyboard.type('1 kg', { delay: 60 });
  const list = page.getByRole('listbox', { name: 'Which product?' });
  await expect(list.getByRole('option')).toHaveCount(2);
  const second = await list.getByRole('option').nth(1).getAttribute('aria-label');
  await page.keyboard.press('ArrowDown');
  await expect(list.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(0);
  await expect(box).toHaveValue('');
  await expect(box).toBeFocused();
  await expect(page.locator('.retail-lines tbody tr').filter({ hasText: second!.split(' · ')[0] })).toHaveCount(1);
  await expect(total(page)).toHaveText(second!.split(' · ')[1]);

  // Escape closes the list and leaves the bill alone.
  await page.keyboard.type('salt', { delay: 60 });
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(total(page)).toHaveText(second!.split(' · ')[1]);
});

test('GSUG-02 a barcode scanned into the box never opens the list', async ({ page }) => {
  const shop = await groceryShop('Scan Kirana');
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/billing');
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeFocused();
  let searches = 0;
  page.on('request', (r) => { if (r.url().includes('/api/retail/products?q=')) searches++; });
  await page.keyboard.type('8901000000019', { delay: 8 });
  await page.keyboard.press('Enter');
  await expect(total(page)).toHaveText('₹25.00');
  expect(searches).toBe(0);
});

test('GONLY-01 a grocery shop has no menu, orders or kitchen words in its menus and settings', async ({ page }) => {
  const shop = await groceryShop('Only Kirana');
  await signIn(page, shop.email, OWNER_PASSWORD);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('button', { name: 'Products & stock' })).toBeVisible();
  for (const name of ['Menu & stock', 'Orders', 'Kitchen']) await expect(nav.getByRole('button', { name })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Expenses & printer' }).click();
  await expect(nav.getByRole('link', { name: 'Expenses' })).toBeVisible();

  await page.goto('/admin/settings');
  await expect(page.getByLabel('New day starts at (hour 0–23)')).toBeVisible();
  await expect(page.getByLabel('Takeaway orders')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();

  for (const path of ['/orders', '/admin/menu', '/admin/reports']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/retail\/billing$/);
  }
});
