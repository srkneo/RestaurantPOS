import { test, expect, request, type Page, type APIRequestContext } from '@playwright/test';
import { BASE_URL, addCategory, addItem, addStaff, ok, ownerApi, pageAs, placedToken, ticket, uid } from './support/pos';

// C10: after the capability work (C1-C9c) a restaurant works exactly as before: every restaurant feature is on,
// the dine-in flow goes POS -> kitchen -> ready -> bill -> paid, and the table is freed. Negative cases: a waiter cannot bill,
// a business without the kitchen screen still takes dine-in orders, a stranger gets no capability list.

const RESTAURANT = ['tables', 'kitchen-screen', 'tokens', 'reservations', 'qr-ordering', 'feedback', 'loyalty', 'stock',
  'recipes', 'combos', 'shifts', 'credit-notes', 'tips', 'expenses'];
const OFF = 'This feature is not in your plan. Ask your provider to switch it on.';

async function addTable(api: APIRequestContext, name: string) {
  return ok(await api.post('/api/admin/tables', { data: { tableNumber: name, isActive: true, sortOrder: 990 } }));
}

async function pickTable(page: Page, name: string) {
  await page.getByLabel('Table', { exact: true }).click();
  await page.getByRole('dialog', { name: 'Tables' }).getByRole('button', { name: `Table ${name}`, exact: true }).click();
}

const boardOf = async (api: APIRequestContext, tableId: number) =>
  (await ok(await api.get('/api/tables'))).find((t: { id: number }) => t.id === tableId);

async function dineInOrder(api: APIRequestContext, itemId: number, tableId: number) {
  return ok(await api.post('/api/orders', {
    data: { orderType: 'DineIn', table: tableId, clientOrderId: crypto.randomUUID(), items: [{ menuItemId: itemId, quantity: 1 }] },
  }));
}

test('R1 the restaurant still has every restaurant feature and its outlet type', async () => {
  const api = await ownerApi();
  const caps = await ok(await api.get('/api/me/capabilities'));
  for (const key of RESTAURANT) expect(caps.capabilities, key).toContain(key);
  const type = await ok(await api.get('/api/admin/settings/outlet-type'));
  expect(typeof type.outletType).toBe('string');
  expect(typeof type.name).toBe('string');
});

test('R2 dine-in on the POS: the table order reaches the kitchen and comes back ready', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  await addTable(api, `R${id}`);
  const kitchen = await pageAs(browser);
  await kitchen.goto('/kitchen');
  await expect(kitchen.getByRole('heading', { name: 'Kitchen', exact: true })).toBeVisible({ timeout: 15_000 });

  const pos = await pageAs(browser);
  await pos.goto('/pos');
  await pickTable(pos, `R${id}`);
  // Search first: other specs add many menu items, so an item can sit under the sticky category bar.
  await pos.getByLabel('Search menu').fill('Fries');
  await pos.getByRole('button', { name: 'Add Fries', exact: true }).click();
  await pos.getByLabel('Search menu').fill('');
  await pos.getByRole('button', { name: 'Place order' }).click();
  const token = await placedToken(pos);
  expect(token).toBeTruthy();

  const card = ticket(kitchen, token);
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card.getByText('1 x Fries')).toBeVisible();
  await card.getByRole('button', { name: 'Mark ready' }).click();
  await expect(pos.getByText(`Order ${token} is ready`)).toBeVisible({ timeout: 10_000 });
  await expect(card).toHaveCount(0);
});

test('R3 the bill is made on the Orders page, paid, and the table shows Paid', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `Smoke ${id}`);
  const item = await addItem(api, { name: `Smoke Dal ${id}`, price: 150, categoryId: category.id });
  const table = await addTable(api, `B${id}`);
  const placed = await dineInOrder(api, item.id, table.id);
  expect((await boardOf(api, table.id)).status).toBe('Occupied');

  const kitchen = await pageAs(browser);
  await kitchen.goto('/kitchen');
  const card = ticket(kitchen, String(placed.tokenNumber));
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.getByText(`1 x Smoke Dal ${id}`)).toBeVisible();
  await card.getByRole('button', { name: 'Mark ready' }).click();
  await expect(card).toHaveCount(0);

  const page = await pageAs(browser);
  await page.goto('/orders');
  const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: String(placed.tokenNumber), exact: true }) });
  await row.getByRole('button', { name: 'Bill', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Make bill' }).click();
  await expect(dialog.getByRole('heading', { name: /^Bill / })).toBeVisible();

  const bill = await ok(await api.get(`/api/orders/${placed.orderId}/bill`));
  const paid = await ok(await api.post(`/api/bills/${bill.id}/payments`, { data: { method: 'cash', amount: Number(bill.total), version: bill.version } }));
  expect(paid.status).toBe('Paid');
  await expect.poll(async () => (await boardOf(api, table.id)).status).toBe('Paid');
  expect((await ok(await api.get(`/api/orders/${placed.orderId}`))).status).toBe('Completed');
});

test('R4 a waiter takes the table order but is refused the bill', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `Waiter ${id}`);
  const item = await addItem(api, { name: `Waiter Tea ${id}`, price: 20, categoryId: category.id });
  const table = await addTable(api, `V${id}`);
  const waiter = await addStaff(api, 'waiter', `Kiran ${id}`);
  const page = await pageAs(browser, waiter.email, waiter.password);
  await expect(page).toHaveURL(/\/pos/);

  const placed = await dineInOrder(api, item.id, table.id);
  const res = await page.request.post(`/api/orders/${placed.orderId}/bill`, { data: {} });
  expect([401, 403]).toContain(res.status());
  expect((await boardOf(api, table.id)).status).toBe('Occupied');
});

test('R5 without the kitchen screen the Kitchen page is not in the plan, and the POS still takes a table order', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  await addTable(api, `K${id}`);
  const page = await pageAs(browser);
  await page.route((url) => url.pathname === '/api/me/capabilities', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ capabilities: ['tables', 'tokens'] }) }));
  await page.goto('/kitchen');
  await expect(page.getByText(OFF)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Kitchen', exact: true })).toHaveCount(0);

  await page.goto('/pos');
  await pickTable(page, `K${id}`);
  await page.getByLabel('Search menu').fill('Fries');
  await page.getByRole('button', { name: 'Add Fries', exact: true }).click();
  await page.getByLabel('Search menu').fill('');
  await page.getByRole('button', { name: 'Place order' }).click();
  expect(await placedToken(page)).toBeTruthy();
});

test('R6 a stranger gets no capability list and no outlet type', async () => {
  const anon = await request.newContext({ baseURL: BASE_URL });
  expect([401, 403, 302]).toContain((await anon.get('/api/me/capabilities', { maxRedirects: 0 })).status());
  expect([401, 403, 302]).toContain((await anon.get('/api/admin/settings/outlet-type', { maxRedirects: 0 })).status());
});
