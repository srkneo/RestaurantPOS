import { test, expect, type Page } from '@playwright/test';
import { addCategory, addItem, ownerApi, placeTakeaway, signIn, uid } from './support/pos';

// FIX10: simple counter businesses without kitchen-screen and tokens hide Handed over and KOT on Orders.
const id = uid();
const itemName = `Fix10 Paneer ${id}`;
const COUNTER_CAPABILITIES = ['loyalty', 'stock', 'sell-by-weight', 'simple-counter', 'shifts', 'credit-notes', 'expenses'];

async function limitTo(page: Page, capabilities: string[]) {
  await page.route((url) => url.pathname === '/api/me/capabilities', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ capabilities }) }));
}

test.beforeAll(async () => {
  const api = await ownerApi();
  const category = await addCategory(api, `Fix10 ${id}`);
  await addItem(api, { name: itemName, price: 100, taxRate: 0, categoryId: category.id });
});

test('FIX10 business without kitchen-screen and tokens hides Handed over and KOT on Orders', async ({ page }) => {
  await limitTo(page, COUNTER_CAPABILITIES);
  await signIn(page);
  const token = await placeTakeaway(page, `Fix10 Asha ${id}`, [itemName]);

  await page.goto('/orders');
  const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: token, exact: true }) });
  await expect(row).toBeVisible();
  await expect(row.getByRole('button', { name: 'Bill', exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Handed over', exact: true })).toHaveCount(0);
  await expect(row.getByRole('button', { name: 'KOT', exact: true })).toHaveCount(0);
});

test('FIX10 restaurant with kitchen-screen and tokens still shows Handed over and KOT until handed over', async ({ page }) => {
  await signIn(page);
  const token = await placeTakeaway(page, `Fix10 Ravi ${id}`, [itemName]);

  await page.goto('/orders');
  const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: token, exact: true }) });
  await expect(row.getByRole('button', { name: 'Bill', exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'KOT', exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Handed over', exact: true })).toBeVisible();
});
