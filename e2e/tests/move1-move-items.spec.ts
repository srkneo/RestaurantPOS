import { test, expect } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, pageAs, uid } from './support/pos';

// MOVE1 (Mahesh, 13 Dec 2026): move one KOT round from one table to another; both table amounts change.
test('MOVE1 move one round from table A to table B', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `MOVE1 Food ${id}`);
  const naan = await addItem(api, { name: `MOVE1 Naan ${id}`, price: 40, taxRate: 0, categoryId: category.id });
  const tea = await addItem(api, { name: `MOVE1 Tea ${id}`, price: 20, taxRate: 0, categoryId: category.id });
  const a = await ok(await api.post('/api/admin/tables', { data: { tableNumber: `MA${id}`, isActive: true, sortOrder: 960, section: `Move ${id}` } }));
  await ok(await api.post('/api/admin/tables', { data: { tableNumber: `MB${id}`, isActive: true, sortOrder: 961, section: `Move ${id}` } }));

  const placed = await ok(await api.post('/api/orders', {
    data: { table: a.id, clientOrderId: crypto.randomUUID(), items: [{ menuItemId: naan.id, quantity: 3 }] },
  }));
  await ok(await api.post(`/api/orders/${placed.orderId}/add-items`, {
    data: { items: [{ menuItemId: tea.id, quantity: 2 }], version: placed.version },
  }));

  const page = await pageAs(browser);
  await page.goto('/tables');
  const floor = page.getByRole('region', { name: `Move ${id}` });
  await expect(floor.getByRole('button', { name: `Open table MA${id}`, exact: true })).toContainText('₹160.00', { timeout: 5000 });

  await page.getByRole('button', { name: `Move items of table MA${id}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText(/^Round 2 /).click();
  await dialog.getByRole('button', { name: new RegExp(`^MB${id}`) }).click();
  const [moved] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/move-items') && r.request().method() === 'POST'),
    dialog.getByRole('button', { name: 'Move', exact: true }).click(),
  ]);
  expect(moved.status()).toBe(200);
  await expect(page.getByText(`Items moved to table MB${id}.`)).toBeVisible();

  await expect(floor.getByRole('button', { name: `Open table MA${id}`, exact: true })).toContainText('₹120.00', { timeout: 5000 });
  const b = floor.getByRole('button', { name: `Open table MB${id}`, exact: true });
  await expect(b).toHaveClass(/pos-tile-occupied/);
  await expect(b).toContainText('₹40.00');
});
