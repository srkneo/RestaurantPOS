import { test, expect } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, STAFF_PASSWORD, addStaff, ok, pageAs, uid } from './support/pos';
import { apiAs, category, dish, expectRefused, getBill, makeBill, newBusiness, order } from './support/biz';

// 4E2E04: manual test plan sections 5 and 6 (MENU-02, 07, 10, 11, 12, 14, 18, 19; TBL-01, 02, 05, 06).
// Each test uses a fresh business so favourites, codes and tables of the shared business stay as they are.

const item = (categoryId: number | null, name: string | null, price: unknown, extra: Record<string, unknown> = {}) =>
  ({ name, price, categoryId, description: null, isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 50, ...extra });

test('MENU-02 a dish without a name, category or a valid price is refused; no category shows Add a category first', async ({ browser }) => {
  const biz = await newBusiness('E2E Menu Neg');
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/admin/menu');
  await expect(page.getByText('Add a category first.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add item' })).toBeDisabled();
  await page.context().close();

  const cat = await category(biz.api, `E2E Neg Cat ${uid()}`);
  await expectRefused(await biz.api.post('/api/admin/menu/items', { data: item(cat.id, '', 100) }), 400, 'Enter a name of up to 100 characters.');
  await expectRefused(await biz.api.post('/api/admin/menu/items', { data: item(null, 'E2E No Cat', 100) }), 400, 'Choose a category.');
  await expectRefused(await biz.api.post('/api/admin/menu/items', { data: item(cat.id, 'E2E Minus', -1) }), 400, 'Enter a price between 0 and 100000.');
  await expectRefused(await biz.api.post('/api/admin/menu/items', { data: item(cat.id, 'E2E Huge', 100001) }), 400, 'Enter a price between 0 and 100000.');
  expect((await biz.api.post('/api/admin/menu/items', { data: item(cat.id, 'E2E Letters', 'abc') })).status()).toBe(400);
  await expectRefused(await biz.api.post('/api/admin/menu/items', { data: item(cat.id, 'E2E Rate', 100, { taxRate: 7 }) }), 400, 'GST rate must be 0, 5, 12, 18 or 28.');
  expect((await ok(await biz.api.get('/api/admin/menu/items'))).length).toBe(0);
});

test('MENU-07 deleting an add-on group keeps the text and price on past bills', async () => {
  const biz = await newBusiness('E2E Menu Addon');
  const cat = await category(biz.api, `E2E Addon Cat ${uid()}`);
  const pizza = await dish(biz.api, cat.id, `E2E Addon Pizza ${uid()}`, 200);
  const group = await ok(await biz.api.post('/api/admin/menu/addon-groups', {
    data: { name: 'Crust', minChoices: 1, maxChoices: 1, isAvailable: true, choices: [{ name: 'Cheese burst', price: 60 }, { name: 'Thin', price: 0 }] },
  }));
  await ok(await biz.api.put(`/api/admin/menu/items/${pizza.id}/addon-groups`, { data: { groupIds: [group.id] } }));
  const cheese = group.choices.find((c: { name: string }) => c.name === 'Cheese burst');
  const placed = await order(biz.api, [{ menuItemId: pizza.id, quantity: 1, choiceIds: [cheese.id] }]);
  const bill = await makeBill(biz.api, placed.orderId);
  expect(bill.itemsTotal).toBe(260);

  const deleted = await biz.api.delete(`/api/admin/menu/addon-groups/${group.id}`);
  expect(deleted.ok()).toBe(true);
  const after = await getBill(biz.api, bill.id);
  expect(after.itemsTotal).toBe(260);
  expect(after.lines[0].options).toContain('Cheese burst');
});

test('MENU-10 MENU-11 short codes: one dish per code, saved in capitals, numbering never changes a code, bad codes refused', async () => {
  const biz = await newBusiness('E2E Menu Codes');
  const cat = await category(biz.api, `E2E Code Cat ${uid()}`);
  const tikka = await dish(biz.api, cat.id, `E2E Code Tikka ${uid()}`, 180, { shortCode: '12' });
  await expectRefused(await biz.api.post('/api/admin/menu/items', { data: item(cat.id, `E2E Code Lassi ${uid()}`, 60, { shortCode: '12' }) }), 400,
    `Short code 12 is already used by ${tikka.name}.`);
  const cpd = await dish(biz.api, cat.id, `E2E Code Paneer ${uid()}`, 220, { shortCode: 'cpd' });
  expect(cpd.shortCode).toBe('CPD');
  const plain = await dish(biz.api, cat.id, `E2E Code Plain ${uid()}`, 40);
  const numbered = await ok(await biz.api.post('/api/admin/menu/items/short-codes/number'));
  expect(numbered.numbered).toBe(1);
  const list = await ok(await biz.api.get('/api/admin/menu/items'));
  const codeOf = (id: number) => list.find((x: { id: number }) => x.id === id).shortCode;
  expect(codeOf(tikka.id)).toBe('12');
  expect(codeOf(cpd.id)).toBe('CPD');
  expect(codeOf(plain.id)).toMatch(/^\d+$/);
  expect(codeOf(plain.id)).not.toBe('12');
  for (const bad of ['ABCDEFGHIJK', 'A B', 'A#1']) {
    await expectRefused(await biz.api.post('/api/admin/menu/items', { data: item(cat.id, `E2E Bad ${uid()}`, 10, { shortCode: bad }) }), 400,
      'A short code is 1 to 10 letters (A-Z) or digits (0-9).');
  }
});

test('MENU-12 at most 24 favourites, and a cashier cannot star a dish', async () => {
  const biz = await newBusiness('E2E Menu Fav');
  const cat = await category(biz.api, `E2E Fav Cat ${uid()}`);
  const dishes = [];
  for (let i = 0; i < 25; i++) dishes.push(await dish(biz.api, cat.id, `E2E Fav ${i} ${uid()}`, 10 + i));
  for (const d of dishes.slice(0, 24)) await ok(await biz.api.put(`/api/admin/menu/items/${d.id}/favorite`, { data: { isFavorite: true } }));
  await expectRefused(await biz.api.put(`/api/admin/menu/items/${dishes[24].id}/favorite`, { data: { isFavorite: true } }), 400,
    'You can have up to 24 favourite dishes. Remove one first.');
  const cashier = await addStaff(biz.api, 'cashier', `E2E Fav Cash ${uid()}`);
  const cashierApi = await apiAs(cashier.email, STAFF_PASSWORD);
  expect((await cashierApi.put(`/api/admin/menu/items/${dishes[0].id}/favorite`, { data: { isFavorite: false } })).status()).toBe(403);
  await cashierApi.dispose();
});

test('MENU-14 a photo that is not JPEG, PNG, WebP or GIF, or too big, is refused', async () => {
  const biz = await newBusiness('E2E Menu Photo');
  const cat = await category(biz.api, `E2E Photo Cat ${uid()}`);
  const d = await dish(biz.api, cat.id, `E2E Photo Dish ${uid()}`, 90);
  const bad = 'Use a JPEG, PNG or WebP photo up to 300 KB.';
  const upload = (name: string, mimeType: string, buffer: Buffer) =>
    biz.api.put(`/api/admin/menu/items/${d.id}/photo`, { multipart: { file: { name, mimeType, buffer } } });
  await expectRefused(await upload('x.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), 400, bad);
  await expectRefused(await upload('x.pdf', 'application/pdf', Buffer.from('%PDF-1.4 test')), 400, bad);
  const big = Buffer.alloc(400 * 1024, 1); // over 300 KB, under the web server's own limit (that one answers 413)
  Buffer.from([0xff, 0xd8, 0xff]).copy(big);
  await expectRefused(await upload('big.jpg', 'image/jpeg', big), 400, bad);
  await expectRefused(await biz.api.put(`/api/admin/menu/items/${d.id}/photo`, { data: { url: 'https://example.com/a.jpg' } }), 400, bad);
});

test('MENU-18 a cashier cannot change the Buy 1 Get 1 flag', async () => {
  const biz = await newBusiness('E2E Menu Bogo');
  const cat = await category(biz.api, `E2E Bogo Cat ${uid()}`);
  const d = await dish(biz.api, cat.id, `E2E Bogo Dish ${uid()}`, 150);
  const manager = await addStaff(biz.api, 'manager', `E2E Bogo Mgr ${uid()}`);
  const managerApi = await apiAs(manager.email, STAFF_PASSWORD);
  const flagged = await ok(await managerApi.put(`/api/admin/menu/items/${d.id}`, { data: item(cat.id, d.name, 150, { buyOneGetOne: true }) }));
  expect(flagged.buyOneGetOne).toBe(true);
  const cashier = await addStaff(biz.api, 'cashier', `E2E Bogo Cash ${uid()}`);
  const cashierApi = await apiAs(cashier.email, STAFF_PASSWORD);
  expect((await cashierApi.put(`/api/admin/menu/items/${d.id}`, { data: item(cat.id, d.name, 150, { buyOneGetOne: false }) })).status()).toBe(403);
  expect((await ok(await biz.api.get('/api/admin/menu/items'))).find((x: { id: number }) => x.id === d.id).buyOneGetOne).toBe(true);
  await managerApi.dispose();
  await cashierApi.dispose();
});

test('MENU-19 a deleted dish leaves the menu and old bills keep its name', async ({ browser }) => {
  const biz = await newBusiness('E2E Menu Del');
  const cat = await category(biz.api, `E2E Del Cat ${uid()}`);
  const d = await dish(biz.api, cat.id, `E2E Del Dish ${uid()}`, 75);
  const placed = await order(biz.api, [{ menuItemId: d.id, quantity: 2 }]);
  const bill = await makeBill(biz.api, placed.orderId);
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/admin/menu');
  await page.locator('#menu-search').fill(d.name);
  const row = page.getByRole('row', { name: new RegExp(d.name) });
  await row.getByRole('button', { name: 'More' }).click();
  await row.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Past orders and bills keep this item. It only leaves the menu.')).toBeVisible();
  const deleted = page.waitForResponse((r) => r.url().endsWith(`/api/admin/menu/items/${d.id}`) && r.request().method() === 'DELETE');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  expect((await deleted).status()).toBe(204);
  await page.context().close();
  expect((await ok(await biz.api.get('/api/admin/menu/items'))).some((x: { id: number }) => x.id === d.id)).toBe(false);
  const after = await getBill(biz.api, bill.id);
  expect(after.lines[0].itemName).toBe(d.name);
  expect(after.itemsTotal).toBe(150);
});

test('TBL-01 TBL-02 a table not in use leaves the POS; number and section checks', async () => {
  const biz = await newBusiness('E2E Tbl Admin');
  const garden = await ok(await biz.api.post('/api/admin/tables', { data: { tableNumber: 'Garden 2', section: 'Garden', isActive: true, sortOrder: 0 } }));
  expect(garden.section).toBe('Garden');
  await expectRefused(await biz.api.post('/api/admin/tables', { data: { tableNumber: '', isActive: true } }), 400, 'Enter a table number');
  await expectRefused(await biz.api.post('/api/admin/tables', { data: { tableNumber: 'Garden 2', isActive: true } }), 400, 'A table with this number already exists.');
  await expectRefused(await biz.api.post('/api/admin/tables', { data: { tableNumber: 'G3', section: 'x'.repeat(41), isActive: true } }), 400,
    'Enter a floor or section name of up to 40 characters.');
  await expectRefused(await biz.api.post('/api/admin/tables', { data: { tableNumber: 'x'.repeat(21), isActive: true } }), 400, 'Enter a table number of up to 20 characters.');
  await ok(await biz.api.put(`/api/admin/tables/${garden.id}`, { data: { tableNumber: 'Garden 2', section: 'Garden', isActive: false, sortOrder: 0 } }));
  const onPos = await ok(await biz.api.get('/api/tables'));
  expect(onPos.some((t: { id: number }) => t.id === garden.id)).toBe(false);
});

test('TBL-05 only the owner and manager can add tables', async () => {
  const biz = await newBusiness('E2E Tbl Roles');
  for (const role of ['cashier', 'waiter']) {
    const staff = await addStaff(biz.api, role, `E2E Tbl ${role} ${uid()}`);
    const staffApi = await apiAs(staff.email, STAFF_PASSWORD);
    expect((await staffApi.post('/api/admin/tables', { data: { tableNumber: `R${uid().slice(0, 4)}`, isActive: true } })).status()).toBe(403);
    expect((await staffApi.get('/api/tables')).status()).toBe(200);
    await staffApi.dispose();
  }
  const manager = await addStaff(biz.api, 'manager', `E2E Tbl Mgr ${uid()}`);
  const managerApi = await apiAs(manager.email, STAFF_PASSWORD);
  await ok(await managerApi.post('/api/admin/tables', { data: { tableNumber: `M${uid().slice(0, 4)}`, isActive: true } }));
  await managerApi.dispose();
});

test('TBL-06 a new QR code stops the old one', async ({ page }) => {
  const biz = await newBusiness('E2E Tbl Qr');
  const codes = await ok(await biz.api.get('/api/admin/tables/qr'));
  expect(codes.length).toBeGreaterThan(0);
  const first = codes[0];
  expect((await page.request.get(`/api/qr/${first.token}`)).status()).toBe(200);
  await ok(await biz.api.post(`/api/admin/tables/${first.id}/qr`));
  const fresh = (await ok(await biz.api.get('/api/admin/tables/qr'))).find((t: { id: number }) => t.id === first.id);
  expect(fresh.token).not.toBe(first.token);
  expect((await page.request.get(`/api/qr/${first.token}`)).status()).toBe(404);
  expect((await page.request.get(`/api/qr/${fresh.token}`)).status()).toBe(200);
  await page.goto(`${BASE_URL}/t/${first.token}`);
  await expect(page.getByText('This QR code is not in use. Please ask the staff.')).toBeVisible();
});
