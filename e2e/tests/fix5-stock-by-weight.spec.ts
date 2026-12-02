import { test, expect } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// FIX5: an item sold by kg or litre takes only the amount sold from stock (recipe x amount), and its Recipe window says what 1 kg sold uses.
const KG = 'Stock 1 kg sold uses. For 250 g a quarter of it is taken from stock when the order is completed.';
const PORTION = 'Stock one portion uses. It is taken from stock when the order is completed.';

test('FIX5 an item sold by kg takes only the amount sold from stock', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const stock = await ok(await api.post('/api/stock', { data: { name: `Fix5 paneer stock ${id}`, unit: 'kg', quantity: 2, lowLevel: 0 } }));
  const category = await addCategory(api, `Fix5 dairy ${id}`);
  const paneer = await addItem(api, { name: `Fix5 paneer ${id}`, price: 400, categoryId: category.id, sellUnit: 'kg' });

  await signIn(page);
  await page.goto('/admin/menu');
  await page.locator('#menu-search').fill(`Fix5 paneer ${id}`);
  const paneerRow = page.getByRole('row', { name: new RegExp(`Fix5 paneer ${id}`) });
  await paneerRow.getByRole('button', { name: 'More' }).click();
  await paneerRow.getByRole('button', { name: 'Recipe', exact: true }).click();
  await expect(page.getByRole('heading', { name: `Recipe of Fix5 paneer ${id}` })).toBeVisible();
  await expect(page.getByText(KG)).toBeVisible();
  await page.getByLabel('Stock item 1').selectOption(String(stock.id));
  await page.getByLabel('Quantity 1').fill('1');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page.getByText(`Recipe of Fix5 paneer ${id} saved.`)).toBeVisible();

  const order = await ok(await api.post('/api/orders', {
    data: { orderType: 'Takeaway', customerName: `Fix5 ${id}`, clientOrderId: crypto.randomUUID(), items: [{ menuItemId: paneer.id, quantity: 1, measure: 0.25 }] },
  }));
  await ok(await api.put(`/api/orders/${order.orderId}/status`, { data: { status: 'Completed' } }));
  let list = await ok(await api.get('/api/stock'));
  expect(list.find((s: { id: number }) => s.id === stock.id).quantity).toBe(1.75);

  // Wrong input: no amount above 0 is refused and takes nothing.
  const refused = await api.post('/api/orders', {
    data: { orderType: 'Takeaway', customerName: `Fix5 zero ${id}`, clientOrderId: crypto.randomUUID(), items: [{ menuItemId: paneer.id, quantity: 1, measure: 0 }] },
  });
  expect(refused.status()).toBe(400);
  list = await ok(await api.get('/api/stock'));
  expect(list.find((s: { id: number }) => s.id === stock.id).quantity).toBe(1.75);
});

test('FIX5 a piece item keeps the one portion text in its Recipe window', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Fix5 snacks ${id}`);
  await addItem(api, { name: `Fix5 samosa ${id}`, price: 20, categoryId: category.id });

  await signIn(page);
  await page.goto('/admin/menu');
  await page.locator('#menu-search').fill(`Fix5 samosa ${id}`);
  const samosaRow = page.getByRole('row', { name: new RegExp(`Fix5 samosa ${id}`) });
  await samosaRow.getByRole('button', { name: 'More' }).click();
  await samosaRow.getByRole('button', { name: 'Recipe', exact: true }).click();
  await expect(page.getByRole('heading', { name: `Recipe of Fix5 samosa ${id}` })).toBeVisible();
  await expect(page.getByText(PORTION)).toBeVisible();
  await expect(page.getByText(KG)).toHaveCount(0);
});
