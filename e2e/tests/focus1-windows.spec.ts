import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ownerApi, signIn, uid } from './support/pos';

// FOCUS1 (27 Dec 2026): a window that opens has the cursor in its first box, also after a click with the mouse.
test('FOCUS1 the bill window: a box has the cursor at once, Enter makes the bill, then the cash is typed', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Focus Cat ${id}`);
  const dish = `Focus Tea ${id}`;
  await addItem(api, { name: dish, price: 20, taxRate: 0, categoryId: category.id, sortOrder: 1 });

  await signIn(page);
  await page.goto('/pos?type=Takeaway');
  await addOnPos(page, dish);
  await page.getByLabel('Customer name').fill(`Focus Ravi ${id}`);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order', exact: true }).click(),
  ]);
  expect(placed.status()).toBe(200);

  await page.getByRole('button', { name: 'Bill & pay' }).click();
  const bill = page.locator('[aria-labelledby="bill-title"]');
  await expect(bill.getByRole('button', { name: 'Make bill' })).toBeVisible();
  await expect(bill.locator('input:focus')).toHaveCount(1);
  const [made] = await Promise.all([
    page.waitForResponse((r) => /\/api\/orders\/\d+\/bill$/.test(r.url()) && r.request().method() === 'POST'),
    page.keyboard.press('Enter'),
  ]);
  expect(made.status(), await made.text()).toBe(201);
  const cash = page.locator('#bill-tendered');
  await expect(cash).toBeFocused();
  await page.keyboard.type('50');
  await expect(cash).toHaveValue('50');
  const [paid] = await Promise.all([
    page.waitForResponse((r) => /\/api\/bills\/\d+\/payments$/.test(r.url()) && r.request().method() === 'POST'),
    page.keyboard.press('Enter'),
  ]);
  expect(paid.status(), await paid.text()).toBe(200);
  await expect(bill.getByText('Paid in full')).toBeVisible();
});

test('FOCUS1 after a menu search one Tab goes to the dish and Enter adds it', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Focus Tab ${id}`);
  const dish = `Focus Rice ${id}`;
  await addItem(api, { name: dish, price: 70, taxRate: 0, categoryId: category.id, sortOrder: 1 });

  await signIn(page);
  await page.goto('/pos?type=Takeaway');
  await page.getByLabel('Search menu').click();
  await page.keyboard.type(dish);
  await page.keyboard.press('Tab');
  await expect(page.locator('.pos-item:focus')).toContainText(dish);
  await page.keyboard.press('Enter');
  await expect(page.locator('.pos-line', { hasText: dish })).toHaveCount(1);
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByLabel('Search menu')).toBeFocused();
});
