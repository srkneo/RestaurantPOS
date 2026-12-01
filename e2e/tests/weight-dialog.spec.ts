import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ownerApi, pageAs, uid } from './support/pos';

test.use({ viewport: { width: 390, height: 844 } });

test('WD1 on a phone the How much? window opens on screen, adds 500 ml, refuses 0 and cancels', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const name = `WD Milk ${id}`;
  const category = await addCategory(api, `WD Dairy ${id}`);
  await addItem(api, { name, price: 60, categoryId: category.id, sellUnit: 'litre' });
  const page = await pageAs(browser);
  await page.goto('/pos');

  const dialog = page.getByRole('dialog', { name, exact: true });
  const lines = page.getByText(`${name} (`);

  // Test case 1
  await addOnPos(page, name);
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(844);

  // FIX12: sticky DialogHeader must never cover the quick amount buttons below it.
  const headerBox = await dialog.locator('.pos-dialog-header').boundingBox();
  const quickBtnBox = await dialog.getByRole('button', { name: '500 ml', exact: true }).boundingBox();
  expect(headerBox).not.toBeNull();
  expect(quickBtnBox).not.toBeNull();
  expect(quickBtnBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height);

  // Test case 2
  await dialog.getByRole('button', { name: '500 ml', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(`${name} (500 ml)`)).toHaveCount(1);

  // Test case 3
  await addOnPos(page, name);
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Amount in litre').fill('0');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Enter more than 0 and at most 100');
  await expect(dialog).toBeVisible();
  await expect(lines).toHaveCount(1);

  // Test case 4
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(lines).toHaveCount(1);
});
