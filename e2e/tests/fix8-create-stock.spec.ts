import { test, expect, type Page } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// FIX8: Create stock item in Sell from stock opens a small window for the quantity in stock now and the warn level;
// Create and link makes the stock item with that quantity (one Opening stock line in its history) and links it.
// Data is created as the owner (the E2E server has no platform account); names start with Fix8 and a unique id.
async function openSellFromStock(page: Page, name: string) {
  await page.goto('/admin/menu');
  await page.getByLabel('Search items').fill(name);
  const row = page.getByRole('row', { name: new RegExp(name) });
  await row.getByRole('button', { name: 'More' }).click();
  await row.getByRole('button', { name: 'Sell from stock', exact: true }).click();
  await expect(page.getByRole('heading', { name: `Sell ${name} from stock`, exact: true })).toBeVisible();
}

test('FIX8 owner creates ghee with 5 kg from Sell from stock; the Stock page shows 5 kg and the item is linked', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Fix8 dairy ${id}`);
  const name = `Fix8 ghee ${id}`;
  const ghee = await addItem(api, { name, price: 650, categoryId: category.id, sellUnit: 'kg' });

  await signIn(page);
  await openSellFromStock(page, name);
  await page.getByRole('button', { name: 'Create stock item', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create stock item', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Quantity in stock now').fill('5');
  await dialog.getByLabel('Warn when at or below').fill('1');
  await dialog.getByRole('button', { name: 'Create and link', exact: true }).click();
  await expect(page.getByText(`Stock item ${name} created with 5 kg and linked to ${name}.`)).toBeVisible();
  await expect(dialog).toHaveCount(0);

  const link = await ok(await api.get(`/api/menu/${ghee.id}/stock-link`));
  expect(link.name).toBe(name);
  expect(link.unit).toBe('kg');
  const list = await ok(await api.get('/api/stock'));
  const item = list.find((s: { name: string }) => s.name === name);
  expect(item.quantity).toBe(5);
  expect(item.lowLevel).toBe(1);
  const moves = await ok(await api.get(`/api/stock/${item.id}/moves`));
  expect(moves.length).toBe(1);
  expect(moves[0].note).toBe('Opening stock');

  await page.goto('/stock');
  await expect(page.getByRole('row', { name: new RegExp(name) }).getByText('5 kg', { exact: true })).toBeVisible();
});

test('FIX8 an empty or negative quantity is refused and Cancel makes no stock item and no link', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Fix8 butter shop ${id}`);
  const name = `Fix8 butter ${id}`;
  const butter = await addItem(api, { name, price: 550, categoryId: category.id, sellUnit: 'kg' });

  await signIn(page);
  await openSellFromStock(page, name);
  await page.getByRole('button', { name: 'Create stock item', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create stock item', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Create and link', exact: true }).click();
  await expect(dialog.getByText('Enter a quantity.', { exact: true })).toBeVisible();
  await dialog.getByLabel('Quantity in stock now').fill('-1');
  await dialog.getByRole('button', { name: 'Create and link', exact: true }).click();
  await expect(dialog.getByText('Enter a quantity from 0 up to 10,00,000.', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('heading', { name: `Sell ${name} from stock`, exact: true })).toBeVisible();

  const list = await ok(await api.get('/api/stock'));
  expect(list.filter((s: { name: string }) => s.name === name).length).toBe(0);
  expect((await ok(await api.get(`/api/menu/${butter.id}/stock-link`))).stockItemId).toBeNull();
});
