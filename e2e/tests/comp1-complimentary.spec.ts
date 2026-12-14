import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, signIn, uid } from './support/pos';

// COMP1b (Mahesh, 13 Dec 2026): the owner makes one dessert complimentary in the bill window; the bill drops by its price.
test('COMP1 one dessert complimentary from the bill window', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Comp Cat ${id}`);
  const thali = `Comp Thali ${id}`;
  const jamun = `Comp Jamun ${id}`;
  await addItem(api, { name: thali, price: 200, categoryId: category.id, sortOrder: 1 });
  await addItem(api, { name: jamun, price: 60, categoryId: category.id, sortOrder: 2 });

  await signIn(page);
  await page.goto('/pos?type=Takeaway');
  await addOnPos(page, thali);
  await addOnPos(page, jamun);
  await page.getByLabel('Customer name').fill(`Comp Ravi ${id}`);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order', exact: true }).click(),
  ]);
  expect(placed.status()).toBe(200);
  const orderId = (await placed.json()).orderId;
  const order = await ok(await api.get(`/api/orders/${orderId}`));
  const jamunLine = order.items.find((i: { itemName: string }) => i.itemName === jamun);

  await page.getByRole('button', { name: 'Bill & pay' }).click();
  await page.getByTestId('bill-comp').click();
  await page.getByTestId(`comp-item-${jamunLine.id}`).check();
  // Negative: no reason is refused, nothing is sent.
  await page.getByRole('button', { name: 'Make complimentary' }).click();
  await expect(page.getByTestId('comp-panel').getByRole('alert')).toBeVisible();
  await page.getByLabel('Reason').fill('Birthday guest');
  await page.getByRole('button', { name: 'Make complimentary' }).click();
  await expect(page.getByTestId('comp-panel')).toHaveCount(0);

  const [made] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === `/api/orders/${orderId}/bill` && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Make bill', exact: true }).click(),
  ]);
  expect(made.status()).toBe(201);
  const bill = await made.json();
  await expect(page.getByTestId('bill-comp-line')).toContainText('60');
  expect(Number(bill.complimentaryValue)).toBe(60);
  expect(Number(bill.itemsTotal)).toBe(200);
  expect(bill.lines.find((l: { itemName: string }) => l.itemName === jamun).complimentary).toBe(true);
});
