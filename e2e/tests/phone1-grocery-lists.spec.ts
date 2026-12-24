import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, signIn } from './support/pos';
import { groceryShop } from './support/grocery';

// PHONE1 (24 Dec 2026): on a phone the buttons of these lists were off the screen to the right.
test('PHONE1 the grocery lists are cards on a phone with every button in reach, and tables on a PC', async ({ page }) => {
  const shop = await groceryShop('E2E Phone1', { products: ['salt', 'biscuits'], discounts: true, customers: true, stock: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, shop.email, OWNER_PASSWORD);
  for (const [path, button] of [['/retail/khata', /Ramesh/], ['/retail/stock', /Salt/], ['/retail/discounts', /Change|Edit/]] as const) {
    await page.goto(path);
    const box = page.locator('.pos-cards-table tbody tr').first();
    await expect(box).toBeVisible();
    await expect(box.locator('td[data-label]').nth(1)).toBeVisible();
    await expect(page.locator('.pos-cards-table tbody').getByRole('button', { name: button }).first()).toBeVisible();
    // Every button of the card is on the screen, without moving the page or the list sideways.
    const right = await box.getByRole('button').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().right));
    expect(right.length).toBeGreaterThan(0);
    expect(Math.max(...right)).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await page.goto('/retail/khata');
  await expect(page.locator('.pos-cards-table thead')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator('.pos-cards-table thead')).toBeVisible();
  await expect(page.locator('.pos-cards-table tbody tr').first()).toHaveCSS('display', 'table-row');
});
