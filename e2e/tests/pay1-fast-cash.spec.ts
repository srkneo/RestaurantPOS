import { test, expect } from '@playwright/test';
import { addCategory, addItem, ownerApi, placeTakeaway, signIn, uid } from './support/pos';

// PAY1: Cash received is optional (empty = exact amount), and quick note buttons fill Cash received and Give back.
const id = uid();
const itemName = `Pay1 Paneer ${id}`;

test.beforeAll(async () => {
  const api = await ownerApi();
  const category = await addCategory(api, `Pay1 ${id}`);
  await addItem(api, { name: itemName, price: 105, taxRate: 0, categoryId: category.id });
});

test('PAY1 pays a bill without typing Cash received', async ({ page }) => {
  await signIn(page);
  await placeTakeaway(page, `Pay1 Asha ${id}`, [itemName]);
  await page.getByRole('button', { name: 'Bill & pay' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Make bill' }).click();

  const tendered = dialog.getByLabel('Cash received');
  await expect(tendered).toHaveAttribute('placeholder', 'Exact amount');
  await expect(tendered).toHaveValue('');
  await expect(dialog.getByText('Give back ₹0.00')).toBeVisible();

  await dialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(dialog.getByText('Paid in full')).toBeVisible();
});

test('PAY1 quick 200 button fills Cash received and shows Give back 95; low cash disables Record payment', async ({ page }) => {
  await signIn(page);
  await placeTakeaway(page, `Pay1 Ravi ${id}`, [itemName]);
  await page.getByRole('button', { name: 'Bill & pay' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Make bill' }).click();

  await dialog.getByLabel('Cash received').fill('90');
  await expect(dialog.getByText('Cash received is less than the amount.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Record payment' })).toBeDisabled();

  await dialog.getByRole('button', { name: '₹200', exact: true }).click();
  await expect(dialog.getByLabel('Cash received')).toHaveValue('200');
  await expect(dialog.getByText('Give back ₹95.00')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Record payment' })).toBeEnabled();

  await dialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(dialog.getByText('Paid in full')).toBeVisible();
});
