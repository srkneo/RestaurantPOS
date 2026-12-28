import { test, expect, type APIRequestContext } from '@playwright/test';
import { OWNER_PASSWORD, PLATFORM_EMAIL, PLATFORM_PASSWORD, STAFF_PASSWORD, addStaff, ok, pageAs, platformApi, uid } from './support/pos';
import { apiAs, category, dish, errorOf, expectRefused, newBusiness, order, putSettings } from './support/biz';

// 4E2E02: manual test plan sections 2, 3, 23 and 26 (PLT-03, 04, 05, 06, 07, 10, 11, 12, 13, 14, 15; SUB-01, 03, 04;
// CAP-02, 03; SEC-08). Every test works on its own fresh business.

let platform: APIRequestContext;
test.beforeAll(async () => { platform = await platformApi(); });
test.afterAll(async () => { await platform.dispose(); });

const istDate = (daysFromToday: number) =>
  new Date(Date.now() + 5.5 * 3600_000 + daysFromToday * 86_400_000).toISOString().slice(0, 10);

async function tenantRow(id: number) {
  const list = await ok(await platform.get('/api/platform/tenants'));
  return list.find((t: { id: number }) => t.id === id);
}

test('PLT-03 a feature that needs another is refused without it', async () => {
  const biz = await newBusiness('E2E Plt Rules');
  await expectRefused(await platform.put(`/api/platform/tenants/${biz.id}/features`, {
    data: { outletType: 'custom', capabilities: ['qr-ordering'] },
  }), 400, 'Capability qr-ordering needs tables.');
  await expectRefused(await platform.put(`/api/platform/tenants/${biz.id}/features`, {
    data: { outletType: 'custom', capabilities: ['recipes'] },
  }), 400, 'Capability recipes needs stock.');
  await expectRefused(await platform.put(`/api/platform/tenants/${biz.id}/features`, {
    data: { outletType: 'no-such-type' },
  }), 400, 'Choose a known outlet type.');
  await ok(await platform.put(`/api/platform/tenants/${biz.id}/features`, { data: { outletType: 'custom', capabilities: ['tables', 'qr-ordering'] } }));
  expect((await tenantRow(biz.id)).capabilities).toEqual(expect.arrayContaining(['tables', 'qr-ordering']));
});

test('PLT-04 CAP-03 reservations switched off hide the page and API, switched on bring the bookings back', async ({ browser }) => {
  const biz = await newBusiness('E2E Plt Resv');
  const booking = await ok(await biz.api.post('/api/reservations', {
    data: { customerName: 'E2E Resv Guest', phone: null, people: 2, date: istDate(1), time: '19:30', tableId: null, note: null },
  }));
  const all = (await ok(await platform.get('/api/platform/tenants'))).find((t: { id: number }) => t.id === biz.id).capabilities as string[];

  await ok(await platform.put(`/api/platform/tenants/${biz.id}/features`, { data: { outletType: 'custom', capabilities: all.filter((c) => c !== 'reservations') } }));
  await expectRefused(await biz.api.get(`/api/reservations?date=${istDate(1)}`), 403, 'Reservations is not in your plan. Ask your provider to switch it on.');
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/reservations');
  await expect(page.getByText('This feature is not in your plan. Ask your provider to switch it on.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Reservations' })).toHaveCount(0);

  await ok(await platform.put(`/api/platform/tenants/${biz.id}/features`, { data: { outletType: 'custom', capabilities: all } }));
  const back = await ok(await biz.api.get(`/api/reservations?date=${istDate(1)}`));
  expect(back.some((r: { id: number }) => r.id === booking.id)).toBe(true);
  await page.context().close();
});

test('PLT-05 demo data only for an empty business', async () => {
  const biz = await newBusiness('E2E Plt Demo');
  const demo = await ok(await platform.post(`/api/platform/tenants/${biz.id}/demo`));
  expect(demo.items).toBeGreaterThan(0);
  expect(demo.orders).toBe(3);
  await expectRefused(await platform.post(`/api/platform/tenants/${biz.id}/demo`), 409,
    'This business already has a menu or orders. Demo data is only for an empty business.');
});

test('PLT-06 SEC-08 support login shows the banner, blocks money and staff changes, and is logged', async ({ browser }) => {
  const biz = await newBusiness('E2E Plt Support');
  const cat = await category(biz.api, `E2E Sup Cat ${uid()}`);
  const item = await dish(biz.api, cat.id, `E2E Sup Dish ${uid()}`, 100);
  const placed = await order(biz.api, [{ menuItemId: item.id, quantity: 1 }]);
  const bill = await ok(await biz.api.post(`/api/orders/${placed.orderId}/bill`, { data: {} }));

  const page = await pageAs(browser, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await ok(await page.request.post(`/api/platform/tenants/${biz.id}/support-login`));
  await page.goto('/pos');
  await expect(page.getByText('Support session: every change is logged. Payments, refunds, voids and password changes are blocked.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'End support session' })).toBeVisible();

  const blocked = 'A support session cannot take payments, void bills, give refunds or change staff and passwords.';
  await expectRefused(await page.request.post(`/api/bills/${bill.id}/payments`, { data: { method: 'Cash', amount: bill.amountDue, tendered: bill.amountDue, version: bill.version } }), 403, blocked);
  await expectRefused(await page.request.post(`/api/bills/${bill.id}/void`, { data: { reason: 'support test', version: bill.version } }), 403, blocked);
  await expectRefused(await page.request.post('/api/staff', { data: { email: `sup-${uid()}@e2e.local`, displayName: 'X', role: 'cashier', password: STAFF_PASSWORD, isDevice: false } }), 403, blocked);
  await expectRefused(await page.request.post('/api/auth/password', { data: { currentPassword: 'x', newPassword: 'Changed#E2E123' } }), 403, blocked);
  // Reading still works, and the bill stayed unpaid.
  expect((await ok(await biz.api.get(`/api/bills/${bill.id}`))).status).toBe('Unpaid');

  const audit = await ok(await biz.api.get('/api/admin/audit'));
  expect(audit.some((row: { action: string; support: boolean }) => row.action === 'SupportLogin')).toBe(true);
  await page.context().close();
});

test('PLT-07 support login refused when the business turned support access off', async () => {
  const biz = await newBusiness('E2E Plt NoSup');
  await ok(await putSettings(biz.api, { allowSupportAccess: false }));
  await expectRefused(await platform.post(`/api/platform/tenants/${biz.id}/support-login`), 400, 'This business has turned off support access.');
});

test('PLT-10 the platform activity log of a business is the same list the owner sees', async () => {
  const biz = await newBusiness('E2E Plt Audit');
  await category(biz.api, `E2E Audit Cat ${uid()}`);
  const mine = await ok(await biz.api.get('/api/admin/audit'));
  const theirs = await ok(await platform.get(`/api/platform/tenants/${biz.id}/audit`));
  expect(mine.length).toBeGreaterThan(0);
  expect(theirs.map((r: { id: number }) => r.id)).toEqual(mine.map((r: { id: number }) => r.id));
  expect((await biz.api.get(`/api/platform/tenants/${biz.id}/audit`)).status()).toBe(403);
});

test('PLT-11 subscription settings change the state; an empty date is free use', async () => {
  const biz = await newBusiness('E2E Plt Sub');
  const saved = await ok(await platform.put(`/api/platform/tenants/${biz.id}/subscription`, {
    data: { plan: 'yearly', paidUntil: istDate(40), graceDays: 5, autoSuspend: true, priceTier: 'shop' },
  }));
  expect(saved.state).toBe('active');
  expect(saved.tier).toBe('shop');
  const row = await tenantRow(biz.id);
  expect(row.state).toBe('active');
  expect(row.paidUntil).toBe(istDate(40));
  const free = await ok(await platform.put(`/api/platform/tenants/${biz.id}/subscription`, { data: { plan: null, paidUntil: null, graceDays: null, autoSuspend: true, priceTier: null } }));
  expect(free.state).toBe('none');
  await expectRefused(await platform.put(`/api/platform/tenants/${biz.id}/subscription`, { data: { plan: 'monthly', paidUntil: istDate(5), graceDays: 61 } }), 400, 'Grace days must be from 0 to 60.');
  await expectRefused(await platform.put(`/api/platform/tenants/${biz.id}/subscription`, { data: { plan: 'weekly', paidUntil: istDate(5) } }), 400, 'Choose trial, monthly, 3 months or yearly.');
});

test('PLT-12 a confirmed UPI claim keeps the new paid-until date', async () => {
  const settings = await ok(await platform.get('/api/platform/payment-settings'));
  if (!settings.upiId) await ok(await platform.put('/api/platform/payment-settings', { data: { upiId: 'e2epos@upi', upiName: 'E2E POS', defaultGraceDays: settings.defaultGraceDays ?? 7 } }));
  const biz = await newBusiness('E2E Plt Claim');
  await ok(await platform.put(`/api/platform/tenants/${biz.id}/subscription`, { data: { plan: 'monthly', paidUntil: istDate(3), graceDays: null, autoSuspend: true, priceTier: null } }));
  await ok(await biz.api.post('/api/subscription/claim', { data: { plan: 'monthly' } }));
  const claimed = await ok(await biz.api.get('/api/subscription'));
  expect(claimed.paidUntil > istDate(3)).toBe(true);
  await expectRefused(await biz.api.post('/api/subscription/claim', { data: { plan: 'monthly' } }), 409, 'Your last payment is still being checked.');

  const payments = await ok(await platform.get(`/api/platform/tenants/${biz.id}/payments`));
  const claim = payments.find((p: { status: string }) => p.status === 'claimed');
  await ok(await platform.post(`/api/platform/tenants/${biz.id}/payments/${claim.id}/confirm`));
  expect((await ok(await biz.api.get('/api/subscription'))).paidUntil).toBe(claimed.paidUntil);
  await expectRefused(await platform.post(`/api/platform/tenants/${biz.id}/payments/${claim.id}/confirm`), 409, 'Only a claimed payment can be confirmed.');
  await expectRefused(await platform.post(`/api/platform/tenants/${biz.id}/payments/${claim.id}/reject`), 409, 'Only a claimed payment can be rejected.');
});

test('PLT-13 shop licences: issue, renew, stop and restore show on the list', async () => {
  const customer = `E2E Licence ${uid()}`;
  const created = await ok(await platform.post('/api/platform/licences', { data: { customer, plan: 'yearly', days: 30 } }));
  const find = async () => (await ok(await platform.get('/api/platform/licences'))).find((l: { id: number }) => l.id === created.id);
  expect((await find()).state).toBe('Active');
  const before = new Date((await find()).paidUntil).getTime();
  await ok(await platform.post(`/api/platform/licences/${created.id}/extend`, { data: { days: 10, plan: null } }));
  expect(new Date((await find()).paidUntil).getTime()).toBeGreaterThan(before);
  await ok(await platform.post(`/api/platform/licences/${created.id}/revoke`));
  expect((await find()).state).toBe('Revoked');
  await ok(await platform.post(`/api/platform/licences/${created.id}/restore`));
  expect((await find()).state).toBe('Active');
  await expectRefused(await platform.post(`/api/platform/licences/${created.id}/extend`, { data: { days: 0 } }), 400, 'Days must be between 1 and');
  await expectRefused(await platform.post('/api/platform/licences', { data: { customer, plan: 'monthly', days: 30 } }), 400, 'Plan must be trial or yearly.');
});

test('PLT-14 support details reach the owners About page', async () => {
  const before = await ok(await platform.get('/api/platform/support'));
  const owner = await newBusiness('E2E Plt About');
  try {
    const phone = '9898989898';
    await ok(await platform.put('/api/platform/support', { data: { ...before, phone, hours: 'E2E 9 to 6' } }));
    const about = await ok(await owner.api.get('/api/about'));
    expect(about.phone).toBe(phone);
    expect(about.hours).toBe('E2E 9 to 6');
  } finally {
    await ok(await platform.put('/api/platform/support', { data: before }));
  }
});

test('PLT-15 diagnostics page loads for the platform and is closed to owners', async ({ browser }) => {
  await ok(await platform.get('/api/platform/diagnostics'));
  const page = await pageAs(browser, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await page.goto('/platform/diagnostics');
  await expect(page.getByRole('heading', { name: 'Server diagnostics' })).toBeVisible();
  await page.context().close();
  const biz = await newBusiness('E2E Plt Diag');
  expect((await biz.api.get('/api/platform/diagnostics')).status()).toBe(403);
});

test('SUB-01 the owner and manager see the subscription; a cashier does not', async ({ browser }) => {
  const biz = await newBusiness('E2E Sub See');
  await ok(await platform.put(`/api/platform/tenants/${biz.id}/subscription`, { data: { plan: 'monthly', paidUntil: istDate(20), graceDays: null, autoSuspend: true, priceTier: null } }));
  const sub = await ok(await biz.api.get('/api/subscription'));
  expect(sub.state).toBe('active');
  expect(sub.daysLeft).toBeGreaterThanOrEqual(19);
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/admin/subscription');
  await expect(page.getByText('Current plan')).toBeVisible();
  const cashier = await addStaff(biz.api, 'cashier', `E2E Sub Cash ${uid()}`);
  const cashierApi = await apiAs(cashier.email, STAFF_PASSWORD);
  expect((await cashierApi.get('/api/subscription')).status()).toBe(403);
  await cashierApi.dispose();
  await page.context().close();
});

test('SUB-03 SUB-04 overdue keeps orders, past grace stops them, never stop keeps them', async ({ browser }) => {
  const biz = await newBusiness('E2E Sub Stop');
  const cat = await category(biz.api, `E2E Stop Cat ${uid()}`);
  const item = await dish(biz.api, cat.id, `E2E Stop Dish ${uid()}`, 50);
  const set = (paidUntil: string, autoSuspend = true) =>
    platform.put(`/api/platform/tenants/${biz.id}/subscription`, { data: { plan: 'monthly', paidUntil, graceDays: 10, autoSuspend, priceTier: null } });

  expect((await ok(await set(istDate(-1)))).state).toBe('overdue');
  await order(biz.api, [{ menuItemId: item.id, quantity: 1 }]);
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/pos');
  await expect(page.getByText(/Payment is due\. New orders stop on/)).toBeVisible();
  await page.context().close();

  expect((await ok(await set(istDate(-11)))).state).toBe('suspended');
  const refused = await biz.api.post('/api/orders', { data: { orderType: 'Takeaway', customerName: 'X', clientOrderId: crypto.randomUUID(), items: [{ menuItemId: item.id, quantity: 1 }] } });
  await expectRefused(refused, 402, 'The subscription has ended. Pay to continue taking orders; everything stays viewable.');
  await ok(await biz.api.get('/api/subscription'));
  const again = await apiAs(biz.email, OWNER_PASSWORD);
  await again.dispose();

  expect((await ok(await set(istDate(-11), false))).state).toBe('overdue');
  await order(biz.api, [{ menuItemId: item.id, quantity: 1 }]);
});

test('CAP-02 an action from a page left open is refused once its feature is switched off', async () => {
  const biz = await newBusiness('E2E Cap Off');
  const cat = await category(biz.api, `E2E Cap Cat ${uid()}`);
  const item = await dish(biz.api, cat.id, `E2E Cap Dish ${uid()}`, 80);
  const tables = await ok(await biz.api.get('/api/tables'));
  expect(tables.length).toBeGreaterThan(1);
  const placed = await order(biz.api, [{ menuItemId: item.id, quantity: 1 }], { orderType: 'DineIn', table: tables[0].id, customerName: null });
  const all = (await tenantRow(biz.id)).capabilities as string[];
  const withoutTables = all.filter((c) => !['tables', 'reservations', 'qr-ordering'].includes(c));
  await ok(await platform.put(`/api/platform/tenants/${biz.id}/features`, { data: { outletType: 'custom', capabilities: withoutTables } }));
  const moved = await biz.api.post(`/api/orders/${placed.orderId}/move`, { data: { tableId: tables[1].id, version: placed.version } });
  await expectRefused(moved, 403, 'Tables is not in your plan. Ask your provider to switch it on.');
  expect(await errorOf(await biz.api.get('/api/tables'))).toContain('Tables is not in your plan.');
  await ok(await platform.put(`/api/platform/tenants/${biz.id}/features`, { data: { outletType: 'custom', capabilities: all } }));
  expect((await ok(await biz.api.get('/api/tables'))).length).toBe(tables.length);
});
