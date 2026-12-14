import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, signIn, uid } from './support/pos';

// OPEN1b (Mahesh, 13 Dec 2026): the owner adds an open item on the POS and it is on the bill with its typed name.
test('OPEN1 open item is added on the POS and printed on the bill', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Open Cat ${id}`);
  const dish = `Open Tea ${id}`;
  await addItem(api, { name: dish, price: 20, categoryId: category.id, sortOrder: 1 });

  await signIn(page);
  await page.goto('/pos?type=Takeaway');
  await addOnPos(page, dish);
  await page.getByTestId('pos-open-item').click();
  const dialog = page.getByRole('dialog', { name: 'Add an open item' });
  // Negative: no name is refused in the dialog.
  await dialog.getByLabel('Price (₹)').fill('350');
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('Name').fill(`Birthday cake decoration ${id}`);
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByLabel('Customer name').fill(`Open Ravi ${id}`);

  const [placed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order', exact: true }).click(),
  ]);
  expect(placed.status()).toBe(200);
  const orderId = (await placed.json()).orderId;
  const order = await ok(await api.get(`/api/orders/${orderId}`));
  const open = order.items.find((i: { isOpenItem: boolean }) => i.isOpenItem);
  expect(open.itemName).toBe(`Birthday cake decoration ${id}`);
  expect(Number(open.unitPrice)).toBe(350);

  const bill = await ok(await api.post(`/api/orders/${orderId}/bill`, { data: {} }));
  expect(bill.lines.map((l: { itemName: string }) => l.itemName)).toContain(`Birthday cake decoration ${id}`);
  // Negative: the hidden open item never shows on the menu.
  const menu = await ok(await api.get('/api/menuitems'));
  expect(JSON.stringify(menu)).not.toContain('"Open item"');
});
