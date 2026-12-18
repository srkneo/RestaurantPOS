import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, STAFF_PASSWORD, addStaff, ok, pageAs, uid } from './support/pos';
import { apiAs, category, dish, expectRefused, newBusiness, placeOrder, putBilling, putSettings, putStore } from './support/biz';

// 4E2E03: manual test plan section 4 (ADM-03, 05, 07, 08, 10, 11, 14, 15, 16, 17, 19, 20).
// Every test changes settings on its own fresh business only.

test('ADM-03 store refuses a 14-character GSTIN, a third header line and a header line over 48 characters', async () => {
  const biz = await newBusiness('E2E Adm Store');
  await expectRefused(await putStore(biz.api, { gstin: '24AAACC1206D1Z' }), 400, 'Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM.');
  await expectRefused(await putStore(biz.api, { receiptHeader: 'Line one\nLine two\nLine three' }), 400, 'The bill header can have at most 2 lines of 48 characters.');
  await expectRefused(await putStore(biz.api, { receiptHeader: 'x'.repeat(49) }), 400, 'The bill header can have at most 2 lines of 48 characters.');
  await expectRefused(await putStore(biz.api, { fssai: '1234567890123' }), 400, 'The FSSAI licence number has 14 digits.');
  const store = await ok(await biz.api.get('/api/admin/store'));
  expect(store.gstin ?? '').toBe('');
  await ok(await putStore(biz.api, { gstin: '24AAACC1206D1ZM', receiptHeader: 'Near the station\nOpen 8 to 11' }));
  expect((await ok(await biz.api.get('/api/admin/store'))).gstin).toBe('24AAACC1206D1ZM');
});

test('ADM-05 ADM-07 bill prefix of 1 to 3 letters or digits and small change from 0 to 20', async () => {
  const biz = await newBusiness('E2E Adm Prefix');
  const prefix = 'Use 1 to 3 letters or digits, for example INV.';
  await expectRefused(await putBilling(biz.api, { billPrefix: 'ABCD' }), 400, prefix);
  await expectRefused(await putBilling(biz.api, { billPrefix: '' }), 400, prefix);
  await expectRefused(await putBilling(biz.api, { billPrefix: 'A-B' }), 400, prefix);
  await ok(await putBilling(biz.api, { billPrefix: 'INV' }));
  const change = 'Small change can be from 0 (off) to 20 rupees.';
  await expectRefused(await putBilling(biz.api, { smallChangeLimit: 21 }), 400, change);
  await expectRefused(await putBilling(biz.api, { smallChangeLimit: -1 }), 400, change);
  await ok(await putBilling(biz.api, { smallChangeLimit: 20 }));
  const saved = await ok(await biz.api.get('/api/admin/billing-settings'));
  expect(saved.billPrefix).toBe('INV');
  expect(saved.smallChangeLimit).toBe(20);
});

test('ADM-08 cashier discount limit saves 10 and refuses 101', async ({ browser }) => {
  const biz = await newBusiness('E2E Adm Disc');
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/admin/billing');
  const field = page.getByLabel('Most discount a cashier gives without a manager PIN (%)');
  await field.fill('10');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/admin/discount-limit') && r.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Save limit' }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByText('Discount limit saved.')).toBeVisible();
  await field.fill('101');
  await page.getByRole('button', { name: 'Save limit' }).click();
  await expect(page.getByText('Enter 0 to 100, or leave it empty for no limit.')).toBeVisible();
  expect((await ok(await biz.api.get('/api/admin/discount-limit'))).cashierMaxDiscountPercent).toBe(10);
  await expectRefused(await biz.api.put('/api/admin/discount-limit', { data: { cashierMaxDiscountPercent: 101 } }), 400, 'Enter 0 to 100, or leave it empty for no limit.');
  await page.context().close();
});

test('ADM-10 ADM-11 order types and the takeaway name rule', async ({ browser }) => {
  const biz = await newBusiness('E2E Adm Types');
  const cat = await category(biz.api, `E2E Types Cat ${uid()}`);
  const item = await dish(biz.api, cat.id, `E2E Types Dish ${uid()}`, 60);
  const lines = [{ menuItemId: item.id, quantity: 1 }];

  await expectRefused(await putSettings(biz.api, { dineInEnabled: false, takeawayEnabled: false, deliveryEnabled: false }), 400, 'Turn on at least one order type.');
  await expectRefused(await putSettings(biz.api, { takeawayEnabled: false, defaultOrderType: 'Takeaway' }), 400, 'The default order type must be turned on.');
  await ok(await putSettings(biz.api, { dineInEnabled: true, takeawayEnabled: false, deliveryEnabled: false, defaultOrderType: 'DineIn' }));
  await expectRefused(await placeOrder(biz.api, lines), 400, 'Takeaway orders are turned off for this outlet.');
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/pos');
  await expect(page.getByLabel('Search menu')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Takeaway', exact: true })).toHaveCount(0);
  await page.context().close();

  await ok(await putSettings(biz.api, { takeawayEnabled: true, takeawayNeedsName: true }));
  await expectRefused(await placeOrder(biz.api, lines, { customerName: null }), 400, "Enter the customer's name for a takeaway order.");
  await expectRefused(await placeOrder(biz.api, lines, { customerName: '   ' }), 400, "Enter the customer's name for a takeaway order.");
  await ok(await placeOrder(biz.api, lines, { customerName: 'E2E Ravi' }));
});

test('ADM-14 kitchen late minutes 1 to 120 and ready token minutes 1 to 240', async () => {
  const biz = await newBusiness('E2E Adm Minutes');
  for (const late of [0, 121]) await expectRefused(await putSettings(biz.api, { lateAfterMinutes: late }), 400, 'Late after 1 to 120 minutes.');
  for (const ready of [0, 241]) await expectRefused(await putSettings(biz.api, { readyTokenMinutes: ready }), 400, 'Show ready tokens for 1 to 240 minutes.');
  await expectRefused(await putSettings(biz.api, { firstToken: 0 }), 400, 'The first token must be from 1 to 9999.');
  await expectRefused(await putSettings(biz.api, { businessDayStartHour: 24 }), 400, 'The business day starts at an hour from 0 to 23.');
  await ok(await putSettings(biz.api, { lateAfterMinutes: 15, readyTokenMinutes: 15, firstToken: 101, businessDayStartHour: 4 }));
  const saved = await ok(await biz.api.get('/api/admin/settings'));
  expect([saved.lateAfterMinutes, saved.readyTokenMinutes, saved.firstToken, saved.businessDayStartHour]).toEqual([15, 15, 101, 4]);
});

test('ADM-15 quick amounts for kg save sorted and refuse bad lists', async () => {
  const biz = await newBusiness('E2E Adm Quick', { type: 'dairy' });
  await ok(await putSettings(biz.api, { quickAmountsKg: [5, 150, 100, 1000] }));
  expect((await ok(await biz.api.get('/api/admin/settings'))).quickAmountsKg).toEqual([5, 100, 150, 1000]);
  await expectRefused(await putSettings(biz.api, { quickAmountsKg: [0] }), 400, 'Each amount must be a whole number from 1 to 100000.');
  await expectRefused(await putSettings(biz.api, { quickAmountsKg: [100001] }), 400, 'Each amount must be a whole number from 1 to 100000.');
  await expectRefused(await putSettings(biz.api, { quickAmountsKg: 'abc' }), 400, 'Enter whole numbers between 1 and 100000');
  await expectRefused(await putSettings(biz.api, { quickAmountsKg: [1, 2, 3, 4, 5, 6, 7, 8, 9] }), 400, 'At most 8 quick amounts are allowed.');
  await expectRefused(await putSettings(biz.api, { quickAmountsKg: [100, 100] }), 400, 'Quick amounts must not contain duplicates.');
  await ok(await putSettings(biz.api, { quickAmountsKg: null }));
  expect((await ok(await biz.api.get('/api/admin/settings'))).quickAmountsKg ?? null).toBeNull();
});

test('ADM-16 ADM-17 delivery and packing charges and the open item highest price', async () => {
  const biz = await newBusiness('E2E Adm Charges');
  await ok(await putSettings(biz.api, { deliveryEnabled: true, packingCharge: 20, deliveryCharge: 40, openItemMaxPrice: 500 }));
  const saved = await ok(await biz.api.get('/api/admin/settings'));
  expect([saved.deliveryEnabled, saved.packingCharge, saved.deliveryCharge, saved.openItemMaxPrice]).toEqual([true, 20, 40, 500]);
  await expectRefused(await putSettings(biz.api, { packingCharge: 501 }), 400, 'The packing charge must be from 0 to 500.');
  await expectRefused(await putSettings(biz.api, { deliveryCharge: 1001 }), 400, 'The delivery charge must be from 0 to 1000.');
  await expectRefused(await putSettings(biz.api, { openItemMaxPrice: 100001 }), 400, 'The open item limit must be from 1 to 100000.');
  await expectRefused(await putSettings(biz.api, { maxItemQuantity: 1000 }), 400, 'The quantity limit must be from 1 to 999.');
});

test('ADM-19 staff of every role can sign in; a used email is refused', async () => {
  const biz = await newBusiness('E2E Adm Staff');
  for (const role of ['manager', 'cashier', 'waiter', 'kitchen']) {
    const staff = await addStaff(biz.api, role, `E2E Staff ${role} ${uid()}`);
    const staffApi = await apiAs(staff.email, STAFF_PASSWORD);
    expect((await staffApi.get('/api/auth/me')).status()).toBe(200);
    await staffApi.dispose();
    if (role === 'cashier') {
      const dup = await biz.api.post('/api/staff', { data: { email: staff.email, displayName: 'Dup', role: 'waiter', password: STAFF_PASSWORD, isDevice: false } });
      expect(dup.status()).toBe(400);
    }
  }
  await expectRefused(await biz.api.post('/api/staff', { data: { email: `nopass-${uid()}@e2e.local`, displayName: 'No Pass', role: 'waiter', password: 'abc12345', isDevice: false } }), 400);
});

test('ADM-20 manager PIN takes only 4 to 6 digits', async () => {
  const biz = await newBusiness('E2E Adm Pin');
  const manager = await addStaff(biz.api, 'manager', `E2E Pin Mgr ${uid()}`);
  for (const pin of ['123', '1234567', 'abcd', '12a4']) {
    await expectRefused(await biz.api.put(`/api/staff/${manager.id}/pin`, { data: { pin } }), 400, 'Use 4 to 6 digits.');
  }
  await ok(await biz.api.put(`/api/staff/${manager.id}/pin`, { data: { pin: '4321' } }));
  const other = await addStaff(biz.api, 'manager', `E2E Pin Mgr2 ${uid()}`);
  await expectRefused(await biz.api.put(`/api/staff/${other.id}/pin`, { data: { pin: '4321' } }), 400, 'Another manager already uses this PIN. Choose a different one.');
});
