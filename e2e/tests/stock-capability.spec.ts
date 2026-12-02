import { test, expect } from '@playwright/test';
import { addCategory, addItem, ownerApi, signIn, uid } from './support/pos';

const STOCK_OFF = 'Stock is not in your plan. Ask your provider to switch it on.';
const RECIPES_OFF = 'Recipes is not in your plan. Ask your provider to switch it on.';

// C7c: stock and recipes are behind the capability check. The default business has both;
// switching a business off needs the platform screens (C9b), so the off cases answer the 403 in the browser.
test('C7c business with stock opens the Stock page with Add stock item', async ({ page }) => {
  await signIn(page);
  await page.goto('/stock');
  await expect(page.getByRole('heading', { name: 'Stock', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add stock item' })).toBeVisible();
  await expect(page.getByText(STOCK_OFF)).toHaveCount(0);
});

test('C7c stock switched off: the page shows the message and no Add stock item', async ({ page }) => {
  await signIn(page);
  await page.route((url) => url.pathname === '/api/stock', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: STOCK_OFF, capability: 'stock' }) }));
  await page.goto('/stock');
  await expect(page.getByText(STOCK_OFF)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add stock item' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Stock report' })).toHaveCount(0);
});

test('C7c recipes switched off: the Recipe dialog shows the message and cannot save', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Cap tea ${id}`);
  await addItem(api, { name: `Cap chai ${id}`, price: 20, categoryId: category.id });
  await signIn(page);
  await page.route((url) => /^\/api\/menu\/\d+\/recipe$/.test(url.pathname), (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: RECIPES_OFF, capability: 'recipes' }) }));
  await page.goto('/admin/menu');
  await page.locator('#menu-search').fill(`Cap chai ${id}`);
  const row = page.getByRole('row', { name: new RegExp(`Cap chai ${id}`) });
  await row.getByRole('button', { name: 'More' }).click();
  await row.getByRole('button', { name: 'Recipe', exact: true }).click();
  await expect(page.getByText(RECIPES_OFF)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save recipe' })).toBeDisabled();
});
