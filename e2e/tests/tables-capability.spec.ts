import { test, expect } from '@playwright/test';
import { addCategory, addItem, ownerApi, placeTakeaway, signIn, uid } from './support/pos';

const TABLES_OFF = 'Tables is not in your plan. Ask your provider to switch it on.';

// C7d: tables are behind the capability check. The default business has tables;
// switching a business off needs the platform screens (C9b), so the off cases answer the 403 in the browser.
test('C7d business with tables opens the Tables page with Add table', async ({ page }) => {
  await signIn(page);
  await page.goto('/admin/tables');
  await expect(page.getByRole('heading', { name: 'Tables', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add table' })).toBeVisible();
  await expect(page.getByText(TABLES_OFF)).toHaveCount(0);
});

test('C7d tables switched off: the Tables page shows the message and no Add table', async ({ page }) => {
  await signIn(page);
  await page.route((url) => url.pathname === '/api/admin/tables', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: TABLES_OFF, capability: 'tables' }) }));
  await page.goto('/admin/tables');
  await expect(page.getByText(TABLES_OFF)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add table' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'QR codes' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('C7d tables switched off: the POS still opens and places a takeaway order', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Cap snacks ${id}`);
  await addItem(api, { name: `Cap puff ${id}`, price: 20, categoryId: category.id });
  await signIn(page);
  await page.route((url) => url.pathname === '/api/tables', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: TABLES_OFF, capability: 'tables' }) }));
  const token = await placeTakeaway(page, `Cap guest ${id}`, [`Cap puff ${id}`]);
  expect(token).not.toBe('');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});
