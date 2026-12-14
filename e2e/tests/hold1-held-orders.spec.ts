import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, signIn, uid } from './support/pos';

// HOLD1 (Mahesh, 13 Dec 2026): hold one takeaway order, place another, then resume the first and place it.
test('HOLD1 hold an order, take another, resume and place the first', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Hold Cat ${id}`);
  const first = `Hold Thali ${id}`;
  const second = `Hold Tea ${id}`;
  await addItem(api, { name: first, price: 150, categoryId: category.id, sortOrder: 1 });
  await addItem(api, { name: second, price: 20, categoryId: category.id, sortOrder: 2 });

  await signIn(page);
  await page.goto('/pos?type=Takeaway');
  // Negative: nothing to hold yet.
  await expect(page.getByRole('button', { name: 'Hold', exact: true })).toBeDisabled();
  await addOnPos(page, first);
  await page.getByLabel('Customer name').fill(`Hold Ravi ${id}`);
  await page.getByRole('button', { name: 'Hold', exact: true }).click();
  await expect(page.getByText('Order put on hold.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Held \(1\)/ })).toBeVisible();
  await expect(page.getByLabel('Customer name')).toHaveValue('');

  await addOnPos(page, second);
  await page.getByLabel('Customer name').fill(`Hold Next ${id}`);
  const [placedSecond] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order', exact: true }).click(),
  ]);
  expect(placedSecond.status()).toBe(200);

  await page.getByRole('button', { name: /^Held \(1\)/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Held orders' });
  await expect(dialog.getByText(`Hold Ravi ${id}`)).toBeVisible();
  await dialog.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByLabel('Customer name')).toHaveValue(`Hold Ravi ${id}`);
  const [placedFirst] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order', exact: true }).click(),
  ]);
  expect(placedFirst.status()).toBe(200);
  const order = await ok(await api.get(`/api/orders/${(await placedFirst.json()).orderId}`));
  expect(order.items.map((i: { itemName: string }) => i.itemName)).toEqual([first]);
  await expect(page.getByRole('button', { name: /^Held/ })).toHaveCount(0);
});
