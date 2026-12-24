import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, signIn } from './support/pos';
import { groceryShop } from './support/grocery';

// LAY1 (24 Dec 2026): on a phone the top of every page is one line, and a window covers the whole screen.
test('LAY1 the phone menu opens with a button, goes to a page and closes', async ({ browser }) => {
  const shop = await groceryShop('Phone Menu');
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/stock');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const top = page.getByRole('banner');
  expect((await top.boundingBox())!.height).toBeLessThan(80);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeHidden();

  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Grocery billing' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Khata' }).click();
  await expect(page).toHaveURL(/\/retail\/khata$/);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.close();
});

test('LAY1 on a laptop the menu is always there, and a window greys out the whole page', async ({ page }) => {
  const shop = await groceryShop('Whole Window');
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/products');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add product' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const box = (await page.locator('.pos-overlay').boundingBox())!;
  expect([box.x, box.y]).toEqual([0, 0]);
});
