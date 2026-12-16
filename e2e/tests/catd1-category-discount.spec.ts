import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ownerApi, signIn, uid } from './support/pos';

// CATD1 (Mahesh, 13 Dec 2026): 10% off drinks only; the food line gets no discount.
test('CATD1 ten percent off drinks only', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const food = await addCategory(api, `Catd Food ${id}`);
  const drinks = await addCategory(api, `Catd Drinks ${id}`);
  const thali = `Catd Thali ${id}`;
  const lassi = `Catd Lassi ${id}`;
  await addItem(api, { name: thali, price: 200, taxRate: 0, categoryId: food.id, sortOrder: 1 });
  await addItem(api, { name: lassi, price: 100, taxRate: 0, categoryId: drinks.id, sortOrder: 2 });

  await signIn(page);
  await page.goto('/pos?type=Takeaway');
  await addOnPos(page, thali);
  await addOnPos(page, lassi);
  await page.getByLabel('Customer name').fill(`Catd Ravi ${id}`);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order', exact: true }).click(),
  ]);
  expect(placed.status()).toBe(200);
  const orderId = (await placed.json()).orderId;

  await page.getByRole('button', { name: 'Bill & pay' }).click();
  await page.getByLabel('Percent off').check();
  await page.getByLabel('Discount (%)').fill('10');
  await page.getByLabel('Discount on').selectOption({ label: `Catd Drinks ${id}` });
  await page.getByLabel('Reason (needed for a category discount)').fill('Happy hour');
  const [made] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === `/api/orders/${orderId}/bill` && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Make bill', exact: true }).click(),
  ]);
  expect(made.status(), await made.text()).toBe(201);
  const bill = await made.json();
  expect(Number(bill.discount)).toBe(10);
  const line = (name: string) => bill.lines.find((l: { itemName: string }) => l.itemName === name);
  expect(Number(line(thali).discount)).toBe(0);
  expect(Number(line(lassi).discount)).toBe(10);
  await expect(page.getByTestId('bill-discount-line')).toContainText(`Catd Drinks ${id} 10%`);
});
