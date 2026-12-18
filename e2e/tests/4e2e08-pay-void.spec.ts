import { test, expect, request } from '@playwright/test';
import { BASE_URL, MANAGER_PIN, addStaff, ok, platformApi, setPin, uid, uniquePhone } from './support/pos';
import { apiAs, category, dish, expectRefused, getBill, makeBill, newBusiness, order, payBill, putBilling, putSettings } from './support/biz';

// 4E2E08: manual test plan sections 10 and 11 (PAY-05 API, 06, 07, 09, 10, 11, 12, 16; VOID-02, 04, 05; STK-10; LOY-05).
// A fresh No GST business per test, so amounts are exact and no other test sees settings changes.

async function shop(prefix: string, price = 441) {
  const biz = await newBusiness(prefix);
  const cat = await category(biz.api, 'Pay');
  const thali = await dish(biz.api, cat.id, 'Gujarati Thali', price, { taxRate: 0 });
  const newBill = async () => makeBill(biz.api, (await order(biz.api, [{ menuItemId: thali.id, quantity: 1 }])).orderId);
  return { ...biz, cat: cat.id as number, thali: thali.id as number, newBill };
}

const pay = (api: any, bill: any, method: string, amount: number, version = bill.version) =>
  api.post(`/api/bills/${bill.id}/payments`, { data: { method, amount, tendered: method === 'Cash' ? amount : null, reference: null, version } });

test('PAY-05 the UPI link carries the amount due and the UPI ID; none without a UPI ID or when paid', async () => {
  const biz = await shop('E2E Pay Upi');
  const bill = await biz.newBill();
  await expectRefused(await biz.api.get(`/api/bills/${bill.id}/upi`), 400, 'Add your UPI ID in billing settings first.');
  await ok(await putBilling(biz.api, { upiId: 'e2eshop@okbank', upiName: 'E2E Shop' }));
  const upi = await ok(await biz.api.get(`/api/bills/${bill.id}/upi`));
  expect([upi.amount, upi.upiId]).toEqual([441, 'e2eshop@okbank']);
  expect(upi.link).toMatch(/^upi:\/\/pay\?/);
  expect(upi.link).toContain('pa=e2eshop@okbank&');
  await payBill(biz.api, bill);
  await expectRefused(await biz.api.get(`/api/bills/${bill.id}/upi`), 400, 'Nothing is due on this bill.');
});

test('PAY-06 and 07 split UPI 200 and cash 241; too much, zero or an unknown method is refused', async () => {
  const biz = await shop('E2E Pay Split');
  let bill = await biz.newBill();
  await expectRefused(await pay(biz.api, bill, 'UPI', 442), 400, 'Only 441.00 is due on this bill.');
  await expectRefused(await pay(biz.api, bill, 'UPI', 0), 400, 'Enter an amount above 0.');
  await expectRefused(await pay(biz.api, bill, 'Bitcoin', 10), 400, 'Choose Cash or UPI.');
  bill = await ok(await pay(biz.api, bill, 'UPI', 200));
  expect([bill.status, bill.amountDue]).toEqual(['Unpaid', 241]);
  await expectRefused(await pay(biz.api, bill, 'UPI', 241.01), 400, 'Only 241.00 is due on this bill.');
  bill = await ok(await pay(biz.api, bill, 'Cash', 241));
  expect(bill.status).toBe('Paid');
  expect(bill.payments.map((p: any) => [p.method, p.amount])).toEqual([['Upi', 200], ['Cash', 241]]);
});

test('PAY-09 and 10 two payments sent at once record one; a paid bill takes no more', async () => {
  const biz = await shop('E2E Pay Twice');
  const bill = await biz.newBill();
  const results = await Promise.all([pay(biz.api, bill, 'Cash', 441), pay(biz.api, bill, 'Cash', 441)]);
  expect(results.filter((r) => r.ok()).length).toBe(1);
  const saved = await getBill(biz.api, bill.id);
  expect(saved.payments.length).toBe(1);
  expect(saved.status).toBe('Paid');
  await expectRefused(await pay(biz.api, saved, 'Cash', 1), 400, 'This bill is already paid.');
});

test('PAY-11 and 12 waive small change: 3 rupees after cash, not before, not above the limit, not when off', async () => {
  const biz = await shop('E2E Pay Waive', 398);
  let bill = await biz.newBill();
  await expectRefused(await pay(biz.api, bill, 'Waived', 398), 400, 'Take the payment first, then waive the small change that is left.');
  bill = await ok(await pay(biz.api, bill, 'Cash', 395));
  await expectRefused(await pay(biz.api, bill, 'Waived', 2), 400, 'Waive exactly the amount still due.');
  bill = await ok(await pay(biz.api, bill, 'Waived', 3));
  expect(bill.status).toBe('Paid');
  expect(bill.payments.find((p: any) => p.method === 'Waived').amount).toBe(3);

  let big = await biz.newBill();
  big = await ok(await pay(biz.api, big, 'Cash', 390));
  await expectRefused(await pay(biz.api, big, 'Waived', 8), 400, 'Only up to 5 rupees of small change can be waived.');
  await ok(await putBilling(biz.api, { smallChangeLimit: 0 }));
  await expectRefused(await pay(biz.api, big, 'Waived', 8), 400, 'Waiving small change is turned off for this outlet.');
});

test('PAY-16 the public bill link opens without sign-in and hides the phone; a changed link opens nothing', async () => {
  const biz = await shop('E2E Pay Link');
  const o = await order(biz.api, [{ menuItemId: biz.thali, quantity: 1 }], { customerPhone: uniquePhone('9') });
  const bill = await makeBill(biz.api, o.orderId);
  expect(bill.shareToken).toBeTruthy();
  const guest = await request.newContext({ baseURL: BASE_URL });
  try {
    const shown = await ok(await guest.get(`/api/public/bill/${encodeURIComponent(bill.shareToken)}`));
    expect(shown.bill.invoiceNumber).toBe(bill.invoiceNumber);
    expect(shown.bill.total).toBe(441);
    expect(shown.bill.customerPhone).toBeNull();
    const changed = bill.shareToken.slice(0, -4) + (bill.shareToken.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect((await guest.get(`/api/public/bill/${encodeURIComponent(changed)}`)).status()).toBe(404);
  } finally {
    await guest.dispose();
  }
});

test('VOID-02 void needs a reason, a short reason, and a right manager PIN for a cashier', async () => {
  const biz = await shop('E2E Void Checks');
  const manager = await addStaff(biz.api, 'manager', `E2E Void Mgr ${uid()}`);
  await setPin(biz.api, manager.id, MANAGER_PIN);
  const cashier = await addStaff(biz.api, 'cashier', `E2E Void Cash ${uid()}`);
  const till = await apiAs(cashier.email, cashier.password);
  const bill = await biz.newBill();
  const voidAs = (api: any, data: Record<string, unknown>) => api.post(`/api/bills/${bill.id}/void`, { data: { version: bill.version, ...data } });
  await expectRefused(await voidAs(biz.api, { reason: '  ' }), 400, 'Give a reason for voiding the bill.');
  await expectRefused(await voidAs(biz.api, { reason: 'x'.repeat(201) }), 400, 'The reason can be at most 200 characters.');
  await expectRefused(await voidAs(till, { reason: 'Wrong item' }), 403, 'A manager PIN is needed for this.');
  await expectRefused(await voidAs(till, { reason: 'Wrong item', approverPin: '9999' }), 403, 'Wrong manager PIN.');
  const voided = await ok(await voidAs(till, { reason: 'Wrong item', approverPin: MANAGER_PIN }));
  expect(voided.status).toBe('Void');
  expect(voided.voidApprovedBy).toBeTruthy();
  await till.dispose();
});

test('VOID-04, 05, STK-10 and LOY-05 a credit note on an earlier day puts stock and points back, once', async () => {
  const biz = await shop('E2E Credit Note', 250);
  // The bill is made in the latest time zone and the credit note in the earliest, so the bill is from an earlier business day.
  await ok(await putSettings(biz.api, { timeZone: 'Pacific/Pago_Pago', businessDayStartHour: 0 }));
  await ok(await biz.api.put('/api/customers/settings', { data: { enabled: true, rupeesPerPoint: 100, pointValue: 1 } }));
  const phone = uniquePhone('9');
  const guest = await ok(await biz.api.post('/api/customers', { data: { name: `E2E CN Guest ${uid()}`, phone, consent: true } }));
  const stock = await ok(await biz.api.post('/api/stock', { data: { name: 'Rice', unit: 'kg', quantity: 10, lowLevel: 0 } }));
  await ok(await biz.api.put(`/api/menu/${biz.thali}/recipe`, { data: { lines: [{ stockItemId: stock.id, quantity: 0.2 }] } }));
  const stockNow = async () => (await ok(await biz.api.get('/api/stock'))).find((s: any) => s.id === stock.id).quantity;

  const o = await order(biz.api, [{ menuItemId: biz.thali, quantity: 2 }], { customerPhone: phone });
  await ok(await biz.api.put(`/api/orders/${o.orderId}/status`, { data: { status: 'Completed' } }));
  const bill = await payBill(biz.api, await makeBill(biz.api, o.orderId));
  expect(bill.pointsEarned).toBe(5);
  expect(await stockNow()).toBeCloseTo(9.6, 3);

  const today = await biz.newBill();
  await expectRefused(await biz.api.post(`/api/bills/${today.id}/credit-note`, { data: { reason: 'Returned', refundMethod: 'Cash', version: today.version } }), 400,
    'This bill is from today. Void it instead.');

  await ok(await putSettings(biz.api, { timeZone: 'Pacific/Kiritimati' }));
  const note = (data: Record<string, unknown>, api = biz.api) =>
    api.post(`/api/bills/${bill.id}/credit-note`, { data: { reason: 'Food returned cold', refundMethod: 'Cash', approverPin: null, version: bill.version, ...data } });
  await expectRefused(await note({ reason: '' }), 400, 'Give a reason for the credit note.');
  await expectRefused(await note({ refundMethod: null }), 400, 'Choose how the money is given back: Cash or UPI.');
  await expectRefused(await note({ refundMethod: 'Waived' }), 400, 'Choose how the money is given back: Cash or UPI.');
  const cashier = await addStaff(biz.api, 'cashier', `E2E CN Cash ${uid()}`);
  const till = await apiAs(cashier.email, cashier.password);
  await expectRefused(await note({}, till), 403, 'A manager PIN is needed for this.');
  await till.dispose();

  const made = await ok(await note({}));
  expect(made.number).toBeTruthy();
  expect([made.total, made.refundMethod, made.refundAmount]).toEqual([500, 'Cash', 500]);
  const original = await getBill(biz.api, bill.id);
  expect(original.invoiceNumber).toBe(bill.invoiceNumber);
  expect(original.creditedAt).toBeTruthy();
  expect(await stockNow()).toBeCloseTo(10, 3);
  const after = await ok(await biz.api.get(`/api/customers/by-phone?phone=${phone}`));
  expect(after.id).toBe(guest.id);
  expect(after.points).toBe(0);
  await expectRefused(await note({ version: original.version }), 409, 'This bill already has a credit note.');
  expect(await stockNow()).toBeCloseTo(10, 3);
});

test('VOID-05 a business without credit notes cannot make one', async () => {
  const platformBiz = await shop('E2E No Credit Note');
  const platform = await platformApi();
  try {
    const all = (await ok(await platform.get('/api/platform/tenants'))).find((t: { id: number }) => t.id === platformBiz.id).capabilities as string[];
    await ok(await platform.put(`/api/platform/tenants/${platformBiz.id}/features`, {
      data: { outletType: 'custom', capabilities: all.filter((c) => c !== 'credit-notes') },
    }));
  } finally {
    await platform.dispose();
  }
  const bill = await payBill(platformBiz.api, await platformBiz.newBill());
  await expectRefused(await platformBiz.api.post(`/api/bills/${bill.id}/credit-note`, {
    data: { reason: 'Returned', refundMethod: 'Cash', approverPin: null, version: bill.version },
  }), 403, 'Credit notes is not in your plan. Ask your provider to switch it on.');
});
