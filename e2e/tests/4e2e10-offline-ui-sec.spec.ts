import { test, expect, request } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, addOnPos, ok, pageAs, platformApi } from './support/pos';
import { category, dish, makeBill, newBusiness, order, putBilling, putSettings } from './support/biz';

// 4E2E10: manual test plan sections on offline orders (OFF), language (UI-01), security (SEC-01, 04, 07) and bill QR negatives (PRN-08).
// Each test makes its own business, so no other test sees its orders or settings.

async function shop(prefix: string) {
  const biz = await newBusiness(prefix);
  const cat = await category(biz.api, 'Off');
  const lassi = await dish(biz.api, cat.id, 'Sweet Lassi', 60, { taxRate: 0 });
  return { ...biz, lassi: lassi.id as number };
}

async function takeawayOnPos(page: any, customer: string, times = 1) {
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByLabel('Customer name').fill(customer);
  for (let i = 0; i < times; i++) await addOnPos(page, 'Sweet Lassi');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByText('No connection. The order is saved on this till and will be sent by itself.').last()).toBeVisible();
}

test('OFF-01/02/03 orders placed offline wait on the till and are sent once when the connection is back', async ({ browser }) => {
  const biz = await shop('E2E Off Send');
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/pos');
  await expect(page.getByLabel('Search menu')).toBeVisible();

  // The dishes come a moment after the page: without them a till that is offline has nothing to sell.
  await expect(page.getByRole('button', { name: 'Add Sweet Lassi', exact: true })).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByText('No connection to the server.')).toBeVisible();
  await takeawayOnPos(page, 'Off Asha');
  await takeawayOnPos(page, 'Off Ravi');
  await expect(page.getByText('2 order(s) waiting to be sent.')).toBeVisible();

  await page.context().setOffline(false);
  await expect(page.getByText(/Offline order sent\. Token \d+/).first()).toBeVisible();
  await expect(page.getByText('order(s) waiting to be sent.', { exact: false })).toHaveCount(0);

  const list = await ok(await biz.api.get('/api/orders'));
  const names = list.map((o: any) => o.customerName).sort();
  expect(names).toEqual(['Off Asha', 'Off Ravi']);

  // A reload sends nothing again: still two orders.
  await page.reload();
  await expect(page.getByLabel('Search menu')).toBeVisible();
  expect((await ok(await biz.api.get('/api/orders'))).length).toBe(2);
});

test('OFF-04 an offline order the server refuses is shown with Try again and Remove', async ({ browser }) => {
  const biz = await shop('E2E Off Refused');
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/pos');
  await expect(page.getByLabel('Search menu')).toBeVisible();

  await expect(page.getByRole('button', { name: 'Add Sweet Lassi', exact: true })).toBeVisible();
  await page.context().setOffline(true);
  await takeawayOnPos(page, 'Off Meena', 2);
  // While the till is offline, the owner lowers the most of one item to 1 from another device.
  await ok(await putSettings(biz.api, { maxItemQuantity: 1 }));

  await page.context().setOffline(false);
  await expect(page.getByText('An offline order was not accepted. See the message at the top.')).toBeVisible();
  await expect(page.getByText(/Not accepted:.*Quantity must be between 1 and 1\./)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  expect((await ok(await biz.api.get('/api/orders'))).length).toBe(0);

  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Not accepted:', { exact: false })).toHaveCount(0);
  expect((await ok(await biz.api.get('/api/orders'))).length).toBe(0);
});

test('UI-01 the language buttons switch the screen to Hindi and Gujarati and the choice stays after a reload', async ({ browser }) => {
  const biz = await shop('E2E Lang');
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/pos');
  const switcher = page.getByRole('group', { name: 'Language' });
  await switcher.getByRole('button', { name: 'हि' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  await expect(page.getByRole('button', { name: 'ऑर्डर भेजें' })).toBeVisible();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  await page.getByRole('group', { name: 'भाषा' }).getByRole('button', { name: 'ગુ' }).click();
  await expect(page.getByRole('button', { name: 'ઓર્ડર આપો' })).toBeVisible();
  await page.getByRole('group', { name: 'ભાષા' }).getByRole('button', { name: 'EN' }).click();
  await expect(page.getByRole('button', { name: 'Place order' })).toBeVisible();
});

test('SEC-01 one business cannot open another business\'s orders or bills', async () => {
  const a = await shop('E2E Sec A');
  const b = await shop('E2E Sec B');
  const o = await order(a.api, [{ menuItemId: a.lassi, quantity: 1 }]);
  const bill = await makeBill(a.api, o.orderId);
  expect((await b.api.get(`/api/orders/${o.orderId}`)).status()).toBe(404);
  expect((await b.api.get(`/api/bills/${bill.id}`)).status()).toBe(404);
  const pay = await b.api.post(`/api/bills/${bill.id}/payments`, { data: { method: 'Cash', amount: 60, tendered: 60, reference: null, version: bill.version } });
  expect(pay.status()).toBe(404);
  const list = await ok(await b.api.get('/api/orders'));
  expect(list.some((x: any) => x.id === o.orderId)).toBeFalsy();
});

test('SEC-04 a disabled business\'s shared bill link stops working', async () => {
  const biz = await shop('E2E Sec Off');
  const bill = await makeBill(biz.api, (await order(biz.api, [{ menuItemId: biz.lassi, quantity: 1 }])).orderId);
  const guest = await request.newContext({ baseURL: BASE_URL });
  try {
    const link = `/api/public/bill/${encodeURIComponent(bill.shareToken)}`;
    await ok(await guest.get(link));
    const platform = await platformApi();
    try {
      await ok(await platform.post(`/api/platform/tenants/${biz.id}/disable`, { data: {} }));
    } finally {
      await platform.dispose();
    }
    expect((await guest.get(link)).status()).toBe(404);
  } finally {
    await guest.dispose();
  }
});

test('SEC-07 two screens adding to one order at once: one wins, the other is told and can try again', async () => {
  const biz = await shop('E2E Sec Race');
  const o = await order(biz.api, [{ menuItemId: biz.lassi, quantity: 1 }]);
  const add = (version: number) => biz.api.post(`/api/orders/${o.orderId}/add-items`, { data: { items: [{ menuItemId: biz.lassi, quantity: 1 }], version } });
  const [r1, r2] = await Promise.all([add(o.version), add(o.version)]);
  const statuses = [r1.status(), r2.status()].sort();
  expect(statuses).toEqual([200, 409]);
  const lost = r1.status() === 409 ? r1 : r2;
  expect(JSON.stringify(await lost.json())).toContain('This order was changed on another screen.');

  const now = await ok(await biz.api.get(`/api/orders/${o.orderId}`));
  await ok(await add(now.version));
  const after = await ok(await biz.api.get(`/api/orders/${o.orderId}`));
  const count = (after.items ?? []).reduce((s: number, i: any) => s + i.quantity, 0);
  expect(count).toBe(3);
});

test('PRN-08 no bill QR when it is turned off or the bill is void', async () => {
  const biz = await shop('E2E Prn Qr');
  const bill = await makeBill(biz.api, (await order(biz.api, [{ menuItemId: biz.lassi, quantity: 1 }])).orderId);
  const origin = 'origin=https%3A%2F%2Fpos.example.com';
  expect((await biz.api.get(`/api/bills/${bill.id}/bill-qr.svg?${origin}`)).status()).toBe(404);
  expect((await ok(await biz.api.get(`/api/bills/${bill.id}/qr-texts?${origin}`))).billLink).toBeNull();

  await ok(await putBilling(biz.api, { billQrOnBill: true }));
  expect((await biz.api.get(`/api/bills/${bill.id}/bill-qr.svg?${origin}`)).status()).toBe(200);
  expect((await ok(await biz.api.get(`/api/bills/${bill.id}/qr-texts?${origin}`))).billLink).toBeTruthy();

  const fresh = await ok(await biz.api.get(`/api/bills/${bill.id}`));
  await ok(await biz.api.post(`/api/bills/${bill.id}/void`, { data: { reason: 'E2E wrong order', version: fresh.version } }));
  expect((await biz.api.get(`/api/bills/${bill.id}/bill-qr.svg?${origin}`)).status()).toBe(404);
  expect((await ok(await biz.api.get(`/api/bills/${bill.id}/qr-texts?${origin}`))).billLink).toBeNull();
});
