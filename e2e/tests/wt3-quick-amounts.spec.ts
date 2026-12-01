import { test, expect } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// WT3: Owner sets quick amounts for kg on Settings; POS shows them in the How much? window and adds the weight line.
const id = uid();
const itemName = `WT3 Elaichi ${id}`;
let previousQuickKg: number[] | null = null;

test.beforeAll(async () => {
  const api = await ownerApi();
  const current = await ok(await api.get('/api/admin/settings'));
  previousQuickKg = current.quickAmountsKg ?? null;
  const category = await addCategory(api, `WT3 Dairy ${id}`);
  await addItem(api, { name: itemName, price: 1200, taxRate: 0, categoryId: category.id, sellUnit: 'kg' });
});

test.afterAll(async () => {
  const api = await ownerApi();
  const current = await ok(await api.get('/api/admin/settings'));
  await ok(await api.put('/api/admin/settings', {
    data: { ...current, quickAmountsKg: previousQuickKg },
  }));
});

test('WT3 owner sets 5 and 150 g; POS shows 5 g and 150 g and adds (150 g)', async ({ page }) => {
  await signIn(page);
  await page.goto('/admin/settings');

  const kgField = page.getByLabel('Quick amounts for kg (grams)');
  await expect(kgField).toBeVisible();
  await kgField.fill('150, 5');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await expect(kgField).toHaveValue('5, 150');

  await page.goto('/pos');
  await page.getByLabel('Search menu').fill(itemName);
  await page.getByRole('button', { name: `Add ${itemName}`, exact: true }).click();

  const dialog = page.getByRole('dialog', { name: itemName, exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '5 g', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '150 g', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '250 g', exact: true })).toHaveCount(0);

  await dialog.getByRole('button', { name: '150 g', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(`${itemName} (150 g)`).first()).toBeVisible();
});
