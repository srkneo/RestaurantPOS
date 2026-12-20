import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, pageAs, uid } from './support/pos';

// MENU2 (Mahesh, 13 Dec 2026): two menus; the POS switches between them and adds a dish from each.
test('MENU2 switch menus on the POS and add a dish from each', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const food = await addCategory(api, `MENU2 Food ${id}`);
  const drinks = await addCategory(api, `MENU2 Drinks ${id}`);
  const dal = `MENU2 Dal ${id}`;
  const lassi = `MENU2 Lassi ${id}`;
  await addItem(api, { name: dal, price: 120, taxRate: 0, categoryId: food.id });
  await addItem(api, { name: lassi, price: 60, taxRate: 0, categoryId: drinks.id });
  const before = await ok(await api.get('/api/admin/menus'));
  const lunch = await ok(await api.post('/api/admin/menus', { data: { name: `Lunch ${id}`, sortOrder: 1, isActive: true, categoryIds: [food.id] } }));
  const bar = await ok(await api.post('/api/admin/menus', { data: { name: `Bar ${id}`, sortOrder: 2, isActive: true, categoryIds: [drinks.id] } }));

  try {
    const page = await pageAs(browser);
    await page.goto('/pos?type=Takeaway');
    const menuBar = page.getByRole('group', { name: 'Menu', exact: true });
    await menuBar.getByRole('button', { name: `Lunch ${id}`, exact: true }).click({ timeout: 5000 });
    await expect(page.getByRole('button', { name: `Add ${lassi}` })).toHaveCount(0);
    await addOnPos(page, dal);

    await menuBar.getByRole('button', { name: `Bar ${id}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `Add ${dal}` })).toHaveCount(0);
    await addOnPos(page, lassi);
    await expect(page.getByText('₹180.00').first()).toBeVisible();
  } finally {
    // Leave the shared test business as it was: other tests expect no menu drop-down.
    await ok(await api.delete(`/api/admin/menus/${lunch.id}`));
    await ok(await api.delete(`/api/admin/menus/${bar.id}`));
    expect((await ok(await api.get('/api/admin/menus'))).menus.length).toBe(before.menus.length);
  }
});
