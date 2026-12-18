import { test, expect, request } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, ok, pageAs, uid } from './support/pos';
import { category, dish, expectRefused, makeBill, newBusiness, order } from './support/biz';

// 4E2E06: manual test plan section 13 and 14 (KDS-07; QR-01 to 07 and 09).
// KDS-03 (late colours) and KDS-04 (ready tokens leave) are covered by the component tests KDS4KitchenTicket and ReadyMinutes,
// which set the clock; an end-to-end copy would wait 2 minutes per run.

async function qrShop(prefix: string) {
  const biz = await newBusiness(prefix);
  const cat = await category(biz.api, 'Starters');
  const tikka = await dish(biz.api, cat.id, 'Paneer Tikka', 180, { taxRate: 0 });
  const drinks = await category(biz.api, 'Drinks');
  const lassi = await dish(biz.api, drinks.id, 'Sweet Lassi', 60, { taxRate: 0 });
  await ok(await biz.api.put('/api/admin/tables/qr-setting', { data: { enabled: true } }));
  const codes = await ok(await biz.api.get('/api/admin/tables/qr'));
  const table5 = codes.find((c: any) => c.tableNumber === '5') ?? codes[4];
  const guest = await request.newContext({ baseURL: BASE_URL });
  return { ...biz, tikka: tikka.id as number, lassi: lassi.id as number, table5, guest };
}

test('KDS-07 a wrong pairing code is refused and 5 wrong codes lock pairing for 10 minutes', async () => {
  const biz = await newBusiness('E2E Kds Pair');
  const claim = (code: string) => biz.api.post('/api/staff/kitchen-pair', { data: { code, deviceUserId: null, name: `Kitchen ${uid()}` } });
  for (let i = 0; i < 5; i++) {
    await expectRefused(await claim(`00000${i}`), 404, 'This code is wrong or expired. Look at the screen for the current code.');
  }
  // A real, fresh code is refused too while locked.
  const screen = await request.newContext({ baseURL: BASE_URL });
  const started = await ok(await screen.post('/api/kitchen-pair/start'));
  await expectRefused(await claim(started.code), 429, 'Too many wrong codes. Wait 10 minutes.');
  expect((await ok(await screen.get(`/api/kitchen-pair/${started.pairId}`))).status).toBe('waiting');
  expect((await screen.get('/api/kitchen-pair/no-such-pair')).status()).toBe(404);
  await screen.dispose();
});

test('QR-01, 02 and 04 guest orders from table 5, a second order joins the token, a printed bill stops more', async ({ browser }) => {
  const biz = await qrShop('E2E Qr Order');
  const page = await browser.newPage();
  await page.goto(`/t/${biz.table5.token}`);
  await expect(page.getByText(`Table ${biz.table5.tableNumber}`)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Menu sections' })).toBeVisible();
  await page.getByLabel('Search dishes').fill('lassi');
  await expect(page.getByRole('button', { name: 'Add Paneer Tikka' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Sweet Lassi' }).click();
  await page.getByLabel('Search dishes').fill('');
  await page.getByRole('button', { name: 'Add Paneer Tikka' }).click();
  await page.getByLabel('Search dishes').fill('zzzz');
  await expect(page.getByText('No dish matches. Try another word.')).toBeVisible();
  await page.getByLabel('Search dishes').fill('');
  await page.getByRole('button', { name: 'Send order', exact: true }).click();
  await expect(page.getByText(/^Order sent\. Your token is \d+\.$/)).toBeVisible();
  const token = Number(/(\d+)\.$/.exec((await page.getByText(/^Order sent\. Your token is/).textContent())!)![1]);

  const open = (await ok(await biz.api.get('/api/orders'))).find((o: any) => o.tokenNumber === token);
  expect(open.orderType).toBe('DineIn');
  expect(open.table.tableNumber).toBe(biz.table5.tableNumber);
  expect(open.items.map((i: any) => i.itemName).sort()).toEqual(['Paneer Tikka', 'Sweet Lassi']);

  const second = await ok(await biz.guest.post(`/api/qr/${biz.table5.token}/order`, {
    data: { items: [{ menuItemId: biz.lassi, quantity: 2 }], clientOrderId: crypto.randomUUID() },
  }));
  expect(second.tokenNumber).toBe(token);
  expect(second.round).toBe(2);

  await makeBill(biz.api, open.id);
  await expectRefused(await biz.guest.post(`/api/qr/${biz.table5.token}/order`, {
    data: { items: [{ menuItemId: biz.lassi, quantity: 1 }], clientOrderId: crypto.randomUUID() },
  }), 409, 'The bill for this table is ready. Please ask the staff to add more.');
  await page.close();
  await biz.guest.dispose();
});

test('QR-03 call waiter and ask for bill reach the staff on the POS', async ({ browser }) => {
  const biz = await qrShop('E2E Qr Call');
  const staff = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await staff.goto('/pos');
  await expect(staff.getByLabel('Search menu')).toBeVisible();
  const call = (kind: string) => biz.guest.post(`/api/qr/${biz.table5.token}/call`, { data: { kind } });
  // The POS joins the live updates a moment after the page shows, so the guest presses again until the staff see it.
  await expect(async () => {
    expect((await ok(await call('waiter'))).message).toBe('A waiter is on the way.');
    await expect(staff.getByText(`Table ${biz.table5.tableNumber} is calling a waiter.`).first()).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  expect((await ok(await call('bill'))).message).toBe('The staff will bring your bill.');
  await expect(staff.getByText(`Table ${biz.table5.tableNumber} asks for the bill.`)).toBeVisible();
  await expectRefused(await call('dance'), 400, 'Choose waiter or bill.');
  await staff.context().close();
  await biz.guest.dispose();
});

test('QR-05 and 06 ordering off shows the menu but refuses orders; a renewed or changed code is not in use', async ({ browser }) => {
  const biz = await qrShop('E2E Qr Off');
  await ok(await biz.api.put('/api/admin/tables/qr-setting', { data: { enabled: false } }));
  const menu = await ok(await biz.guest.get(`/api/qr/${biz.table5.token}`));
  expect(menu.ordering).toBe(false);
  await expectRefused(await biz.guest.post(`/api/qr/${biz.table5.token}/order`, {
    data: { items: [{ menuItemId: biz.tikka, quantity: 1 }], clientOrderId: crypto.randomUUID() },
  }), 403, 'Ordering by QR is off here. Please call the staff.');
  const page = await browser.newPage();
  await page.goto(`/t/${biz.table5.token}`);
  await expect(page.getByText('Ordering from the table is off here. Please call the staff.')).toBeVisible();
  await expect(page.getByText('Paneer Tikka')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send order' })).toHaveCount(0);

  const changed = biz.table5.token.slice(0, -2) + (biz.table5.token.endsWith('xx') ? 'yy' : 'xx');
  expect((await biz.guest.get(`/api/qr/${changed}`)).status()).toBe(404);
  await page.goto(`/t/${changed}`);
  await expect(page.getByText('This QR code is not in use. Please ask the staff.')).toBeVisible();
  await page.close();
  await biz.guest.dispose();
});

test('QR-07 add-on rules on the QR menu: a required choice is enforced', async () => {
  const biz = await qrShop('E2E Qr Addon');
  const group = await ok(await biz.api.post('/api/admin/menu/addon-groups', {
    data: { name: 'Crust', minChoices: 1, maxChoices: 1, choices: [{ name: 'Cheese burst', price: 60 }, { name: 'Thin', price: 0 }] },
  }));
  await ok(await biz.api.put(`/api/admin/menu/items/${biz.tikka}/addon-groups`, { data: { groupIds: [group.id] } }));
  const send = (choiceIds: number[] | null) => biz.guest.post(`/api/qr/${biz.table5.token}/order`, {
    data: { items: [{ menuItemId: biz.tikka, quantity: 1, choiceIds }], clientOrderId: crypto.randomUUID() },
  });
  expect((await send(null)).status()).toBe(400);
  const ids = group.choices.map((c: any) => c.id);
  expect((await send(ids)).status()).toBe(400);
  const placed = await ok(await send([ids[0]]));
  const saved = (await ok(await biz.api.get('/api/orders'))).find((o: any) => o.tokenNumber === placed.tokenNumber);
  expect(saved.items[0].unitPrice).toBe(240);
  await biz.guest.dispose();
});

test('QR-09 feedback needs 1 to 5 stars, is taken once per bill, and the page asks for stars', async ({ browser }) => {
  const biz = await qrShop('E2E Qr Feedback');
  await ok(await biz.api.put('/api/admin/feedback-setting', { data: { enabled: true } }));
  const o = await order(biz.api, [{ menuItemId: biz.tikka, quantity: 1 }]);
  const bill = await makeBill(biz.api, o.orderId);
  const link = await ok(await biz.api.get(`/api/bills/${bill.id}/feedback-link`));
  const token = link.token;
  const give = (data: Record<string, unknown>) => biz.guest.post(`/api/feedback/${encodeURIComponent(token)}`, { data });
  await expectRefused(await give({ rating: 0, comment: null }), 400, 'Choose 1 to 5 stars.');
  await expectRefused(await give({ rating: 6, comment: null }), 400, 'Choose 1 to 5 stars.');

  const page = await browser.newPage();
  await page.goto(`/feedback/${encodeURIComponent(token)}`);
  await expect(page.getByText('How was your visit?')).toBeVisible();
  await page.getByRole('button', { name: 'Send feedback' }).click();
  await expect(page.getByText('Tap the stars to rate your visit.')).toBeVisible();
  await page.close();

  expect((await ok(await give({ rating: 4, comment: 'Good food' }))).message).toBe('Thank you!');
  await expectRefused(await give({ rating: 5, comment: null }), 409, 'Thank you, we already have your feedback for this bill.');
  expect((await biz.guest.get(`/api/feedback/${encodeURIComponent(token)}x`)).status()).toBe(404);
  await biz.guest.dispose();
});
