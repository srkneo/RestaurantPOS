import { test, expect } from '@playwright/test';
import { addCategory, addStaff, ownerApi, signIn, uid } from './support/pos';

// Tiny valid 1x1 PNG buffer decoded by Chromium canvas and resized to 600x600 JPEG.
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

// IMG1c: owner uploads and removes a dish photo on Menu page, sees it on POS tile; cashier gets 403.
test('IMG1c owner uploads dish photo, sees it on Menu & POS, removes it; cashier is refused', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  await addCategory(api, `PhotoCat ${id}`);
  const dish = `PhotoPaneer ${id}`;
  const cashier = await addStaff(api, 'cashier', `PhotoCashier ${id}`);

  const ownerPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(ownerPage);
  await ownerPage.goto('/admin/menu');

  // Create a new item with a staged photo upload inside the Add item dialog.
  await ownerPage.getByRole('button', { name: 'Add item' }).click();
  const addDialog = ownerPage.getByRole('dialog');
  await addDialog.getByLabel('Name').fill(dish);
  await addDialog.getByLabel('Price (₹)').fill('150');
  await addDialog.getByLabel('Upload photo').setInputFiles({ name: 'dish.png', mimeType: 'image/png', buffer: SAMPLE_PNG });
  await addDialog.getByRole('button', { name: 'Save' }).click();
  await expect(ownerPage.getByText('Saved.')).toBeVisible();

  await ownerPage.locator('#menu-search').fill(dish);
  const row = ownerPage.getByRole('row', { name: new RegExp(dish) });
  await expect(row.locator('img.pos-menu-thumb')).toBeVisible();

  // POS shows the photo thumbnail on the dish tile.
  await ownerPage.goto('/pos');
  await ownerPage.getByLabel('Search menu').fill(dish);
  const posBtn = ownerPage.getByRole('button', { name: `Add ${dish}`, exact: true });
  await expect(posBtn.locator('img.pos-item-photo')).toBeVisible();

  // Negative: cashier has no upload control on Menu and PUT /photo returns 403.
  const menuList = await api.get('/api/admin/menu/items').then((r) => r.json());
  const created = menuList.find((x: { name: string }) => x.name === dish);
  expect(created).toBeTruthy();

  const cashierContext = await browser.newContext();
  const cashierPage = await cashierContext.newPage();
  await signIn(cashierPage, cashier.email, cashier.password);
  await cashierPage.goto('/admin/menu');
  await expect(cashierPage.getByLabel('Upload photo')).toHaveCount(0);
  const putRes = await cashierPage.request.put(`/api/admin/menu/items/${created.id}/photo`, {
    multipart: { file: { name: 'dish.png', mimeType: 'image/png', buffer: SAMPLE_PNG } },
  });
  expect(putRes.status()).toBe(403);
  await cashierContext.close();

  // Edit dialog hides Find photo when unconfigured and Remove photo deletes the photo.
  await ownerPage.goto('/admin/menu');
  await ownerPage.locator('#menu-search').fill(dish);
  await ownerPage.getByRole('row', { name: new RegExp(dish) }).getByRole('button', { name: 'Edit' }).click();
  const editDialog = ownerPage.getByRole('dialog');
  await expect(editDialog.getByRole('button', { name: 'Find photo' })).toHaveCount(0);
  await editDialog.getByRole('button', { name: 'Remove photo' }).click();
  await expect(editDialog.getByRole('button', { name: 'Remove photo' })).toHaveCount(0);
  await editDialog.getByRole('button', { name: 'Cancel' }).click();

  await ownerPage.goto('/pos');
  await ownerPage.getByLabel('Search menu').fill(dish);
  await expect(ownerPage.getByRole('button', { name: `Add ${dish}`, exact: true }).locator('img')).toHaveCount(0);
  await ownerPage.close();
});
