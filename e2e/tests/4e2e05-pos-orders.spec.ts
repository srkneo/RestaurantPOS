import { test, expect, type Page } from '@playwright/test';
import { MANAGER_PIN, OWNER_PASSWORD, addOnPos, addStaff, ok, pageAs, setPin, uid } from './support/pos';
import { apiAs, category, dish, expectRefused, makeBill, newBusiness, order, placeOrder, putSettings } from './support/biz';

// 4E2E05: manual test plan sections 7, 8 and 12 (POS-02, 03, 04, 06, 07, 10, 12, 14, 16, 25, 26; KEY-01 F3, 02, 07; ORD-01, 04, 06).
// Each test works on its own fresh business.

async function shop(prefix: string) {
  const biz = await newBusiness(prefix);
  const cat = await category(biz.api, 'Counter');
  const tikka = await dish(biz.api, cat.id, 'Paneer Tikka', 180, { taxRate: 0, shortCode: '12' });
  const lassi = await dish(biz.api, cat.id, 'Sweet Lassi', 60, { taxRate: 0, shortCode: '3' });
  const tables = await ok(await biz.api.get('/api/tables'));
  return { ...biz, cat: cat.id as number, tikka: tikka.id as number, lassi: lassi.id as number, tables };
}

const dineIn = (table: { id: number }) => ({ orderType: 'DineIn', table: table.id, customerName: null });

test('POS-02, 03 and 04 empty order refused, one order for a double tap, quantity above the limit refused', async () => {
  const biz = await shop('E2E Pos Basics');
  await expectRefused(await placeOrder(biz.api, []), 400, 'Order must contain at least one item.');
  const clientOrderId = crypto.randomUUID();
  const [a, b] = await Promise.all([1, 2].map(() => placeOrder(biz.api, [{ menuItemId: biz.tikka, quantity: 1 }], { clientOrderId })));
  const placed = await Promise.all([a, b].filter((r) => r.ok()).map((r) => r.json()));
  expect(placed.length).toBeGreaterThan(0);
  expect(new Set(placed.map((p) => p.orderId)).size).toBe(1);
  const today = await ok(await biz.api.get('/api/orders'));
  expect(today.filter((o: any) => o.id === placed[0].orderId).length).toBe(1);
  expect(today.length).toBe(1);

  await ok(await putSettings(biz.api, { maxItemQuantity: 50 }));
  await expectRefused(await placeOrder(biz.api, [{ menuItemId: biz.tikka, quantity: 51 }]), 400, 'Quantity must be between 1 and 50.');
  await expectRefused(await placeOrder(biz.api, [{ menuItemId: biz.tikka, quantity: 0 }]), 400, 'Quantity must be between 1 and 50.');
  await order(biz.api, [{ menuItemId: biz.tikka, quantity: 50 }]);
});

test('POS-06 and 07 a new round joins the unpaid bill with the same number; after a part payment it is refused', async () => {
  const biz = await shop('E2E Pos Rounds');
  const o = await order(biz.api, [{ menuItemId: biz.tikka, quantity: 1 }], dineIn(biz.tables[2]));
  const bill = await makeBill(biz.api, o.orderId);
  expect(bill.total).toBe(180);
  const current = await ok(await biz.api.get(`/api/orders/${o.orderId}`));
  const more = await ok(await biz.api.post(`/api/orders/${o.orderId}/add-items`, {
    data: { items: [{ menuItemId: biz.lassi, quantity: 1 }], version: current.version },
  }));
  expect(more.tokenNumber).toBe(o.tokenNumber);
  const again = await ok(await biz.api.get(`/api/orders/${o.orderId}/bill`));
  expect([again.id, again.invoiceNumber, again.total]).toEqual([bill.id, bill.invoiceNumber, 240]);

  const part = await ok(await biz.api.post(`/api/bills/${again.id}/payments`, {
    data: { method: 'Cash', amount: 100, tendered: 100, reference: null, version: again.version },
  }));
  expect(part.amountDue).toBe(140);
  const latest = await ok(await biz.api.get(`/api/orders/${o.orderId}`));
  await expectRefused(await biz.api.post(`/api/orders/${o.orderId}/add-items`, {
    data: { items: [{ menuItemId: biz.lassi, quantity: 1 }], version: latest.version },
  }), 409, 'This order has a bill. Void the bill first to change the order.');
});

test('POS-10 delivery checks: mobile, address, no table, cleaned +91 number, delivery off', async () => {
  const biz = await shop('E2E Pos Delivery');
  await ok(await putSettings(biz.api, { deliveryEnabled: true }));
  const line = [{ menuItemId: biz.tikka, quantity: 1 }];
  const delivery = (extra: Record<string, unknown>) =>
    placeOrder(biz.api, line, { orderType: 'Delivery', customerName: 'Ravi', customerPhone: '9876543210', deliveryAddress: '12 Station Road, Anand', ...extra });
  await expectRefused(await delivery({ customerPhone: 'abcdefghij' }), 400, 'Enter a valid phone number.');
  for (const phone of ['987654321', '5876543210', null]) {
    await expectRefused(await delivery({ customerPhone: phone }), 400, "Enter the customer's 10-digit mobile number for a delivery order.");
  }
  for (const address of ['abc', 'x'.repeat(301), null]) {
    await expectRefused(await delivery({ deliveryAddress: address }), 400, 'Enter the delivery address (5 to 300 characters).');
  }
  await expectRefused(await delivery({ customerName: null }), 400, "Enter the customer's name for a delivery order.");
  await expectRefused(await delivery({ table: biz.tables[0].id }), 400, 'A delivery order has no table. Choose Dine-in for a table.');
  for (const phone of ['+91 98765 43210', '919876543210', '09876543210']) {
    const placed = await ok(await delivery({ customerPhone: phone }));
    const saved = await ok(await biz.api.get(`/api/orders/${placed.orderId}`));
    expect(saved.customerPhone).toBe('9876543210');
  }
  await ok(await putSettings(biz.api, { deliveryEnabled: false }));
  await expectRefused(await delivery({}), 400, 'Delivery orders are turned off for this outlet.');
});

test('POS-14 open item: price above the limit, no name or price 0 refused; a waiter cannot add one; a cashier needs the PIN', async () => {
  const biz = await shop('E2E Pos Open');
  await ok(await putSettings(biz.api, { openItemMaxPrice: 500 }));
  const open = (name: string | null, price: number) => [{ menuItemId: 0, quantity: 1, openName: name, openPrice: price }];
  await expectRefused(await placeOrder(biz.api, open('Extra raita', 501)), 400, 'The open item price must be more than 0 and at most 500.');
  await expectRefused(await placeOrder(biz.api, open('Extra raita', 0)), 400, 'The open item price must be more than 0 and at most 500.');
  await expectRefused(await placeOrder(biz.api, open('', 40)), 400, 'Give the open item a name (1 to 60 characters).');
  await expectRefused(await placeOrder(biz.api, open('x'.repeat(61), 40)), 400, 'Give the open item a name (1 to 60 characters).');
  await order(biz.api, open('Extra raita', 40));

  const waiter = await addStaff(biz.api, 'waiter', `E2E Open Waiter ${uid()}`);
  const waiterApi = await apiAs(waiter.email, waiter.password);
  await expectRefused(await waiterApi.post('/api/orders', {
    data: { ...dineIn(biz.tables[0]), clientOrderId: crypto.randomUUID(), items: open('Extra raita', 40) },
  }), 403, 'Only a cashier, manager or the owner can add an open item.');
  await waiterApi.dispose();

  const manager = await addStaff(biz.api, 'manager', `E2E Open Mgr ${uid()}`);
  await setPin(biz.api, manager.id, MANAGER_PIN);
  const cashier = await addStaff(biz.api, 'cashier', `E2E Open Cash ${uid()}`);
  const till = await apiAs(cashier.email, cashier.password);
  await expectRefused(await placeOrder(till, open('Extra raita', 40)), 403, 'A manager PIN is needed for this.');
  await ok(await placeOrder(till, open('Extra raita', 40), { approverPin: MANAGER_PIN }));
  await till.dispose();

});

test('POS-25 and 26 move, merge and split on tables; split with nothing chosen is refused', async () => {
  const biz = await shop('E2E Pos Tables');
  const [t3, t7, t8] = [biz.tables[2], biz.tables[6], biz.tables[7]];
  const first = await order(biz.api, [{ menuItemId: biz.tikka, quantity: 2 }, { menuItemId: biz.lassi, quantity: 1 }], dineIn(t3));
  let current = await ok(await biz.api.get(`/api/orders/${first.orderId}`));
  current = await ok(await biz.api.post(`/api/orders/${first.orderId}/move`, { data: { tableId: t7.id, version: current.version } }));
  expect(current.tableId ?? current.table?.id).toBe(t7.id);
  await expectRefused(await biz.api.post(`/api/orders/${first.orderId}/move`, { data: { tableId: t7.id, version: current.version } }), 400,
    'The order is already on this table.');

  const second = await order(biz.api, [{ menuItemId: biz.lassi, quantity: 2 }], dineIn(t8));
  const target = await ok(await biz.api.get(`/api/orders/${second.orderId}`));
  await expectRefused(await biz.api.post(`/api/orders/${second.orderId}/merge`, {
    data: { fromOrderId: second.orderId, version: target.version, fromVersion: target.version },
  }), 400, 'Choose another order to merge.');
  const merged = await ok(await biz.api.post(`/api/orders/${second.orderId}/merge`, {
    data: { fromOrderId: first.orderId, version: target.version, fromVersion: current.version },
  }));
  const count = (o: any) => o.items.reduce((n: number, i: any) => n + i.quantity, 0);
  expect(count(merged)).toBe(5);
  const bill = await makeBill(biz.api, second.orderId);
  expect(bill.total).toBe(2 * 180 + 3 * 60);

  const third = await order(biz.api, [{ menuItemId: biz.tikka, quantity: 2 }, { menuItemId: biz.lassi, quantity: 1 }], dineIn(t3));
  const before = await ok(await biz.api.get(`/api/orders/${third.orderId}`));
  await expectRefused(await biz.api.post(`/api/orders/${third.orderId}/split`, { data: { lines: [], version: before.version } }), 400,
    'Choose the items to split off.');
  const tikkaLine = before.items.find((i: any) => i.menuItemId === biz.tikka);
  await expectRefused(await biz.api.post(`/api/orders/${third.orderId}/split`, {
    data: { lines: [{ orderItemId: tikkaLine.id, quantity: 3 }], version: before.version },
  }), 400, 'Only 2 x Paneer Tikka on this order.');
  const split = await ok(await biz.api.post(`/api/orders/${third.orderId}/split`, {
    data: { lines: [{ orderItemId: tikkaLine.id, quantity: 1 }], version: before.version },
  }));
  expect(split.id).not.toBe(third.orderId);
  expect(count(split)).toBe(1);
  expect(count(await ok(await biz.api.get(`/api/orders/${third.orderId}`)))).toBe(2);
});

test('POS-26 the Split window asks to choose an item before splitting', async ({ browser }) => {
  const biz = await shop('E2E Pos Split UI');
  await order(biz.api, [{ menuItemId: biz.tikka, quantity: 2 }], dineIn(biz.tables[2]));
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/orders');
  await page.getByRole('button', { name: 'More', exact: true }).first().click();
  await page.getByRole('button', { name: 'Split order', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: /^Split token/ });
  await dialog.getByRole('button', { name: 'Split', exact: true }).click();
  await expect(page.getByText('Choose at least one item to split off.')).toBeVisible();
  await page.context().close();
});

test('POS-12 holding a 21st order is refused; a dish no longer available is left out on resume', async ({ browser }) => {
  const biz = await shop('E2E Pos Hold');
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/pos?type=Takeaway');
  await addOnPos(page, 'Paneer Tikka');
  await addOnPos(page, 'Sweet Lassi');
  await page.getByLabel('Customer name').fill('Hold Ravi');
  await page.getByRole('button', { name: 'Hold', exact: true }).click();
  await expect(page.getByText('Order put on hold.')).toBeVisible();

  await ok(await biz.api.put(`/api/admin/menu/items/${biz.lassi}/availability`, { data: { isAvailable: false } }));
  await page.reload();
  await page.getByRole('button', { name: /^Held \(1\)/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Held orders' });
  await dialog.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByText('Not added, no longer on the menu: Sweet Lassi')).toBeVisible();
  await expect(page.locator('.pos-line', { hasText: 'Paneer Tikka' })).toHaveCount(1);
  await expect(page.locator('.pos-line', { hasText: 'Sweet Lassi' })).toHaveCount(0);

  // Fill this device's held list to 20 (copies of one held order), then try to hold one more.
  await page.getByRole('button', { name: 'Hold', exact: true }).click();
  await expect(page.getByText('Order put on hold.').last()).toBeVisible();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('pos-held:'))!;
    const list = JSON.parse(localStorage.getItem(key)!);
    const filled = Array.from({ length: 20 }, (_, i) => ({ ...list[0], id: `e2e-${i}` }));
    localStorage.setItem(key, JSON.stringify(filled));
  });
  await page.reload();
  await expect(page.getByRole('button', { name: /^Held \(20\)/ })).toBeVisible();
  await addOnPos(page, 'Paneer Tikka');
  await page.getByRole('button', { name: 'Hold', exact: true }).click();
  await expect(page.getByText('You can hold at most 20 orders. Resume or remove one first.')).toBeVisible();
  await expect(page.locator('.pos-line', { hasText: 'Paneer Tikka' })).toHaveCount(1);
  await page.context().close();
});

test('POS-16 short code quantity 0 or 100 is refused; KEY-02 + and n typed in search stay text', async ({ browser }) => {
  const biz = await shop('E2E Pos Keys');
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/pos?type=Takeaway');
  const box = page.getByLabel('Short code', { exact: true });
  for (const entry of ['0*12', '100*12']) {
    await box.fill(entry);
    await box.press('Enter');
    await expect(page.getByText('Quantity must be 1 to 99.').last()).toBeVisible();
  }
  await expect(page.locator('.pos-line')).toHaveCount(0);
  await box.fill('3*12');
  await box.press('Enter');
  const line = page.locator('.pos-line', { hasText: 'Paneer Tikka' });
  await expect(line.locator('.pos-qty')).toHaveText('3');

  await page.keyboard.press('F3');
  const search = page.getByLabel('Search menu');
  await expect(search).toBeFocused();
  await page.keyboard.type('+-n');
  await page.keyboard.press('Delete');
  await expect(search).toHaveValue('+-n');
  await expect(line.locator('.pos-qty')).toHaveText('3');
  await expect(page.locator('.pos-line')).toHaveCount(1);
  await search.fill('');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+f');
  await expect(search).toBeFocused();
  await page.context().close();
});

test('KEY-07 untick Show shortcut hints hides the key hints on this device only', async ({ browser }) => {
  const biz = await shop('E2E Pos Hints');
  const open = async (): Promise<Page> => {
    const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/pos?type=Takeaway');
    await expect(page.getByLabel('Search menu')).toBeVisible();
    // The shortcut keys work once the menu has loaded.
    await expect(page.locator('.pos-item').first()).toBeVisible();
    return page;
  };
  const first = await open();
  await expect(first.locator('kbd.pos-key-hint').first()).toBeVisible();
  await first.keyboard.press('F1');
  const help = first.getByRole('dialog', { name: 'Keyboard shortcuts' });
  const tick = help.getByLabel('Show shortcut hints on this device');
  await expect(tick).toBeChecked();
  await tick.uncheck();
  await first.keyboard.press('Escape');
  await expect(first.locator('kbd.pos-key-hint')).toHaveCount(0);
  await first.reload();
  await expect(first.getByLabel('Search menu')).toBeVisible();
  await expect(first.locator('kbd.pos-key-hint')).toHaveCount(0);

  const other = await open();
  await expect(other.locator('kbd.pos-key-hint').first()).toBeVisible();
  await first.context().close();
  await other.context().close();
});

test('ORD-01, 04 and 06 Orders lists today with search; delivery shows Sent out; Customer left frees a paid table', async ({ browser }) => {
  const biz = await shop('E2E Ord Page');
  await ok(await putSettings(biz.api, { deliveryEnabled: true }));
  const take = await order(biz.api, [{ menuItemId: biz.tikka, quantity: 1 }], { customerName: 'Ord Asha' });
  const dlv = await order(biz.api, [{ menuItemId: biz.lassi, quantity: 1 }], {
    orderType: 'Delivery', customerName: 'Ord Ravi', customerPhone: '9876543210', deliveryAddress: '12 Station Road, Anand',
  });
  const v = (await ok(await biz.api.get(`/api/orders/${dlv.orderId}`))).version;
  await ok(await biz.api.put(`/api/orders/${dlv.orderId}/status`, { data: { status: 'Ready', version: v } }));
  const table = biz.tables[4];
  const dine = await order(biz.api, [{ menuItemId: biz.tikka, quantity: 1 }], dineIn(table));
  // The table asks for Customer left only when the food was served and the bill is paid.
  for (const status of ['Ready', 'Served']) {
    const version = (await ok(await biz.api.get(`/api/orders/${dine.orderId}`))).version;
    await ok(await biz.api.put(`/api/orders/${dine.orderId}/status`, { data: { status, version } }));
  }
  const bill = await makeBill(biz.api, dine.orderId);
  await ok(await biz.api.post(`/api/bills/${bill.id}/payments`, { data: { method: 'Cash', amount: bill.amountDue, tendered: null, reference: null, version: bill.version } }));

  const list = await ok(await biz.api.get('/api/orders'));
  expect(list.map((o: any) => o.id).sort()).toEqual([take.orderId, dlv.orderId, dine.orderId].sort());

  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/orders');
  await expect(page.getByText('Ord Asha')).toBeVisible();
  await expect(page.getByText('Ord Ravi')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sent out', exact: true })).toBeVisible();
  const search = page.locator('#orders-search');
  await search.fill(String(take.tokenNumber));
  await expect(page.getByText('Ord Asha')).toBeVisible();
  // A token number can also be part of a phone number, so the name shows that the search hides the others.
  await search.fill('ord asha');
  await expect(page.getByText('Ord Asha')).toBeVisible();
  await expect(page.getByText('Ord Ravi')).toHaveCount(0);

  await page.goto('/pos');
  await page.locator('#pos-table').click();
  const leave = page.getByRole('button', { name: `Customer left table ${table.tableNumber}` });
  await expect(leave).toBeVisible();
  await leave.click();
  await expect(leave).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Table ${table.tableNumber}`, exact: true })).toContainText('Free');
  await page.context().close();
});
