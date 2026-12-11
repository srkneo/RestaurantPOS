import { test, expect } from '@playwright/test';
import { addCategory, addItem, addStaff, ownerApi, signIn, uid } from './support/pos';

// SC1b: the owner gives a dish a short code on the Menu page; the cashier types it on the POS and presses Enter.
// The code is unique per run (the e2e database is shared), so no other spec can own it.
test('SC1b short code + Enter adds the dish; an unknown code adds nothing', async ({ browser }) => {
  const id = uid();
  const code = id.slice(-8).toUpperCase();
  const api = await ownerApi();
  const category = await addCategory(api, `Codes ${id}`);
  const dish = `Masala Dosa ${id}`;
  await addItem(api, { name: dish, price: 100, categoryId: category.id, sortOrder: 1 });
  const cashier = await addStaff(api, 'cashier', `Code Cashier ${id}`);

  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const ownerPage = await ownerContext.newPage();
  await signIn(ownerPage);
  await ownerPage.goto('/admin/menu');
  await ownerPage.getByLabel('Search items').fill(dish);
  const row = ownerPage.getByRole('row', { name: new RegExp(dish) });
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = ownerPage.getByRole('dialog');
  await dialog.getByLabel('Short code').fill(code.toLowerCase());
  const [saved] = await Promise.all([
    ownerPage.waitForResponse((r) => r.url().includes('/api/admin/menu/items/') && r.request().method() === 'PUT'),
    dialog.getByRole('button', { name: 'Save' }).click(),
  ]);
  expect(saved.status(), await saved.text()).toBe(200);
  // Saved in capitals and shown beside the name.
  await expect(row.getByText(code, { exact: true })).toBeVisible();
  await ownerContext.close();

  const cashierContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const cashierPage = await cashierContext.newPage();
  await signIn(cashierPage, cashier.email, cashier.password);
  await cashierPage.goto('/pos');
  await cashierPage.getByRole('button', { name: 'Takeaway', exact: true }).click();
  const box = cashierPage.getByLabel('Short code', { exact: true });
  await box.fill(code);
  await box.press('Enter');
  await expect(box).toHaveValue('');
  await box.fill(code.toLowerCase());
  await box.press('Enter');
  const line = cashierPage.locator('.pos-line', { hasText: dish });
  await expect(line.locator('.pos-qty')).toHaveText('2');

  // Negative: an unknown code shows the message and adds nothing.
  const unknown = `NO${code}`.slice(0, 10);
  await box.fill(unknown);
  await box.press('Enter');
  await expect(cashierPage.getByText(`No dish with code ${unknown}`)).toBeVisible();
  await expect(line.locator('.pos-qty')).toHaveText('2');
  await cashierContext.close();
});
