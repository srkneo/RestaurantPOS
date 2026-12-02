import { test, expect, type Page } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, placedToken, signIn, uid } from './support/pos';

// ST5c: Sell from stock on the Menu page links a menu item to the one stock item it is sold straight from.
// Data is created as the owner (the E2E server has no platform account); names start with St5c and a unique id.
async function openSellFromStock(page: Page, name: string) {
  await page.goto('/admin/menu');
  await page.getByLabel('Search items').fill(name);
  const row = page.getByRole('row', { name: new RegExp(name) });
  await row.getByRole('button', { name: 'More' }).click();
  await row.getByRole('button', { name: 'Sell from stock', exact: true }).click();
  await expect(page.getByRole('heading', { name: `Sell ${name} from stock`, exact: true })).toBeVisible();
}

test('ST5c owner links a kg item to its stock item, sells 100 g on the POS and stock goes from 200 to 199.9', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const stockName = `St5c paneer block ${id}`;
  const stock = await ok(await api.post('/api/stock', { data: { name: stockName, unit: 'kg', quantity: 200, lowLevel: 0 } }));
  const category = await addCategory(api, `St5c dairy ${id}`);
  const name = `St5c paneer ${id}`;
  const paneer = await addItem(api, { name, price: 400, categoryId: category.id, sellUnit: 'kg' });

  await signIn(page);
  await openSellFromStock(page, name);
  await page.getByRole('radio', { name: stockName, exact: true }).click();
  await page.getByRole('button', { name: 'Save link', exact: true }).click();
  await expect(page.getByText(`${name} now takes from stock item ${stockName}.`)).toBeVisible();
  expect((await ok(await api.get(`/api/menu/${paneer.id}/stock-link`))).stockItemId).toBe(stock.id);

  const customer = `St5c buyer ${id}`;
  await page.goto('/pos');
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByLabel('Customer name').fill(customer);
  await addOnPos(page, name);
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Amount in kg').fill('0.1');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText(`${name} (100 g)`)).toHaveCount(1);
  await page.getByRole('button', { name: 'Place order' }).click();
  await placedToken(page);

  const orders = await ok(await api.get('/api/orders'));
  const order = orders.find((o: { customerName: string | null }) => o.customerName === customer);
  expect(order).toBeTruthy();
  await ok(await api.put(`/api/orders/${order.id}/status`, { data: { status: 'Completed' } }));
  const list = await ok(await api.get('/api/stock'));
  expect(list.find((s: { id: number }) => s.id === stock.id).quantity).toBe(199.9);
});

test('ST5c Create stock item makes a stock item with the item name in l and links it', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `St5c milk shop ${id}`);
  const name = `St5c loose milk ${id}`;
  const milk = await addItem(api, { name, price: 60, categoryId: category.id, sellUnit: 'litre' });

  await signIn(page);
  await openSellFromStock(page, name);
  await page.getByRole('button', { name: 'Create stock item', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'Create stock item', exact: true });
  await create.getByLabel('Quantity in stock now').fill('0');
  await create.getByRole('button', { name: 'Create and link', exact: true }).click();
  await expect(page.getByText(`Stock item ${name} created with 0 l and linked to ${name}.`)).toBeVisible();

  const link = await ok(await api.get(`/api/menu/${milk.id}/stock-link`));
  expect(link.name).toBe(name);
  expect(link.unit).toBe('l');
  const list = await ok(await api.get('/api/stock'));
  expect(list.find((s: { name: string }) => s.name === name).quantity).toBe(0);
});

test('ST5c an item with a recipe cannot be linked and keeps no link', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const stockName = `St5c curd stock ${id}`;
  const stock = await ok(await api.post('/api/stock', { data: { name: stockName, unit: 'kg', quantity: 5, lowLevel: 0 } }));
  const category = await addCategory(api, `St5c curd ${id}`);
  const name = `St5c curd ${id}`;
  const curd = await addItem(api, { name, price: 120, categoryId: category.id, sellUnit: 'kg' });
  await ok(await api.put(`/api/menu/${curd.id}/recipe`, { data: { lines: [{ stockItemId: stock.id, quantity: 1 }] } }));

  await signIn(page);
  await openSellFromStock(page, name);
  await page.getByRole('radio', { name: stockName, exact: true }).click();
  await page.getByRole('button', { name: 'Save link', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `Sell ${name} from stock`, exact: true });
  await expect(dialog.getByRole('alert')).toHaveText('This item already has a recipe. Remove the recipe first.');
  await expect(dialog).toBeVisible();
  expect((await ok(await api.get(`/api/menu/${curd.id}/stock-link`))).stockItemId).toBeNull();
});

test('ST5c a kg item does not offer a stock item counted in l', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const kgStock = `St5c kg stock ${id}`;
  const litreStock = `St5c litre stock ${id}`;
  await ok(await api.post('/api/stock', { data: { name: kgStock, unit: 'kg', quantity: 1, lowLevel: 0 } }));
  await ok(await api.post('/api/stock', { data: { name: litreStock, unit: 'l', quantity: 1, lowLevel: 0 } }));
  const category = await addCategory(api, `St5c units ${id}`);
  const name = `St5c khoya ${id}`;
  await addItem(api, { name, price: 500, categoryId: category.id, sellUnit: 'kg' });

  await signIn(page);
  await openSellFromStock(page, name);
  await expect(page.getByRole('radio', { name: kgStock, exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: litreStock, exact: true })).toHaveCount(0);
});

test('ST5c a business without stock sees no Sell from stock button', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `St5c no stock ${id}`);
  const name = `St5c lassi ${id}`;
  await addItem(api, { name, price: 50, categoryId: category.id });
  // Switching stock off needs the platform, so the list is answered in the browser (like FIX7).
  await page.route((url) => url.pathname === '/api/me/capabilities', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ capabilities: ['tables', 'tokens', 'kitchen-screen', 'recipes'] }) }));

  await signIn(page);
  await page.goto('/admin/menu');
  await page.getByLabel('Search items').fill(name);
  const row = page.getByRole('row', { name: new RegExp(name) });
  await row.getByRole('button', { name: 'More' }).click();
  await expect(row.getByRole('button', { name: 'Recipe', exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Sell from stock', exact: true })).toHaveCount(0);
});
