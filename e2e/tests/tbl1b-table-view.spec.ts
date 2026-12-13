import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, addStaff, ok, ownerApi, pageAs, uid } from './support/pos';

// TBL1b (Mahesh, 13 Dec 2026): the table view groups tables by floor or section; a tile shows the minutes and the
// running amount, tapping it opens the POS with that table, and a waiter gets no print or payment icon.

test('TBL1b table view: section, tap to order, amount on the tile', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `TBL1b Food ${id}`);
  const dish = `TBL1b Dal ${id}`;
  await addItem(api, { name: dish, price: 120, taxRate: 0, categoryId: category.id });
  await ok(await api.post('/api/admin/tables', { data: { tableNumber: `V${id}`, isActive: true, sortOrder: 950, section: `Floor ${id}` } }));

  const page = await pageAs(browser);
  await page.goto('/tables');
  const floor = page.getByRole('region', { name: `Floor ${id}` });
  await expect(floor.getByRole('heading', { name: `Floor ${id}` })).toBeVisible({ timeout: 5000 });
  const tile = floor.getByRole('button', { name: `Open table V${id}`, exact: true });
  await expect(tile).toHaveClass(/pos-tile-free/);

  await tile.click();
  await expect(page).toHaveURL(/\/pos\?table=\d+/);
  await expect(page.getByLabel('Table', { exact: true })).toContainText(`Table V${id}`);
  await addOnPos(page, dish);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order' }).click(),
  ]);
  expect(placed.status()).toBe(200);
  await expect(page.getByText(/Order placed\. Token \d+/).last()).toBeVisible();

  await page.goto('/tables');
  const running = page.getByRole('region', { name: `Floor ${id}` }).getByRole('button', { name: `Open table V${id}`, exact: true });
  await expect(running).toHaveClass(/pos-tile-occupied/, { timeout: 5000 });
  await expect(running).toContainText('₹120.00');
  await expect(running).toContainText('min');
  await expect(page.getByRole('button', { name: `Print bill for table V${id}` })).toBeVisible();

  await page.getByRole('button', { name: `See order of table V${id}` }).click();
  await expect(page.getByRole('dialog').getByText(`1 x ${dish}`)).toBeVisible();
});

test('TBL1b a waiter sees the order icon but no print or payment icon (negative)', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `TBL1b Drinks ${id}`);
  const drink = `TBL1b Lassi ${id}`;
  await addItem(api, { name: drink, price: 60, taxRate: 0, categoryId: category.id });
  await ok(await api.post('/api/admin/tables', { data: { tableNumber: `W${id}`, isActive: true, sortOrder: 951, section: `Roof ${id}` } }));
  const waiter = await addStaff(api, 'waiter', `TBL1b Waiter ${id}`);

  const page = await pageAs(browser, waiter.email, waiter.password);
  await page.goto('/tables');
  await page.getByRole('button', { name: `Open table W${id}`, exact: true }).click({ timeout: 5000 });
  await addOnPos(page, drink);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order' }).click(),
  ]);
  expect(placed.status()).toBe(200);

  await page.goto('/tables');
  await expect(page.getByRole('button', { name: `See order of table W${id}` })).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole('button', { name: `Print bill for table W${id}` })).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Take payment for table W${id}` })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Add table' })).toHaveCount(0);
});
