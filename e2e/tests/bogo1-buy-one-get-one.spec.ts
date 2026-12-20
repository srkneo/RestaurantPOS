import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, signIn, uid } from './support/pos';

// BOGO1b (Mahesh, 13 Dec 2026): two pizzas marked Buy 1 Get 1 are billed with one free.
test('BOGO1 two marked pizzas billed with one free', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Bogo Cat ${id}`);
  const pizza = `Bogo Pizza ${id}`;
  const item = await addItem(api, { name: pizza, price: 200, categoryId: category.id, sortOrder: 1, buyOneGetOne: true });
  expect(item.buyOneGetOne).toBe(true);

  await signIn(page);
  await page.goto('/pos?type=Takeaway');
  await addOnPos(page, pizza);
  await addOnPos(page, pizza);
  // BOGO2: the POS cart applies Buy 1 Get 1 automatically before placing the order.
  await expect(page.getByTestId('pos-bogo-line')).toContainText('200');
  await page.getByLabel('Customer name').fill(`Bogo Ravi ${id}`);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order', exact: true }).click(),
  ]);
  expect(placed.status()).toBe(200);
  const orderId = (await placed.json()).orderId;
  const order = await ok(await api.get(`/api/orders/${orderId}`));
  expect(order.items.reduce((sum: number, i: { quantity: number }) => sum + i.quantity, 0)).toBe(2);

  await page.getByRole('button', { name: 'Bill & pay' }).click();
  const bogo = page.getByTestId('bill-bogo');
  await expect(bogo).toContainText('1 free');
  await expect(bogo).toHaveAttribute('aria-pressed', 'true');

  const [made] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === `/api/orders/${orderId}/bill` && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Make bill', exact: true }).click(),
  ]);
  expect(made.status()).toBe(201);
  const bill = await made.json();
  expect(Number(bill.itemsTotal)).toBe(400);
  expect(Number(bill.buyOneGetOneValue)).toBe(200);
  await expect(page.getByTestId('bill-bogo-line')).toContainText('200');
});
