import { test, expect } from '@playwright/test';
import { addStaff, ok, uid } from './support/pos';
import {
  GSTIN, apiAs, category, dish, expectRefused, makeBill, newBusiness, order, payBill, putBilling, putStore,
} from './support/biz';

// 4E2E09: manual test plan sections 15 to 19 (DAY-02, 03, 04, 07; STK-02, 03, 11; RES-02, 03, 04; RPT-01, 02, 04).
// Each test uses its own fresh business, so the day's figures are only this test's.

async function shop(prefix: string) {
  const biz = await newBusiness(prefix);
  const cat = await category(biz.api, 'Day');
  const item = (name: string, price: number) => dish(biz.api, cat.id, name, price, { taxRate: 0 });
  const sell = async (menuItemId: number, quantity = 1) => makeBill(biz.api, (await order(biz.api, [{ menuItemId, quantity }])).orderId);
  return { ...biz, item, sell };
}

function istDate(daysAhead: number) {
  const d = new Date(Date.now() + 5.5 * 3600_000 + daysAhead * 86400_000);
  return d.toISOString().slice(0, 10);
}

test('DAY-02, 03 and 07 cash in and out, till expense and close shift with expected cash 3,641', async () => {
  const biz = await shop('E2E Day Shift');
  const thali = await biz.item('Big Order', 2441);
  await expectRefused(await biz.api.post('/api/shifts/current/movements', { data: { kind: 'In', amount: 500, reason: 'change from bank' } }), 400, 'Open a shift first.');
  await expectRefused(await biz.api.post('/api/expenses', { data: { category: 'Milk', amount: 100, paidFrom: 'Till', note: null } }), 400,
    'Open a till shift first, or choose paid from elsewhere.');
  await ok(await biz.api.post('/api/shifts/open', { data: { openingCash: 1000 } }));
  await payBill(biz.api, await biz.sell(thali.id));

  const move = (data: Record<string, unknown>) => biz.api.post('/api/shifts/current/movements', { data });
  await ok(await move({ kind: 'In', amount: 500, reason: 'change from bank' }));
  await ok(await move({ kind: 'Out', amount: 200, reason: 'milk' }));
  await expectRefused(await move({ kind: 'Out', amount: 50, reason: '' }), 400, 'Give a reason, for example "Milk vendor".');
  await expectRefused(await move({ kind: 'Out', amount: 0, reason: 'milk' }), 400, 'Enter an amount above 0, up to 10,00,000.');
  await expectRefused(await move({ kind: 'Sideways', amount: 10, reason: 'milk' }), 400, 'Choose cash in or cash out.');

  const expense = (data: Record<string, unknown>) => biz.api.post('/api/expenses', { data: { category: 'Milk', paidFrom: 'Till', note: null, ...data } });
  for (const amount of [0, -5]) await expectRefused(await expense({ amount }), 400, 'Enter an amount above 0, up to 10,00,000.');
  await expectRefused(await expense({ amount: 100, category: 'Party' }), 400, 'Choose a category from the list.');
  await expectRefused(await expense({ amount: 100, paidFrom: 'Bank' }), 400, 'Choose paid from the till or from elsewhere.');
  await ok(await expense({ amount: 100 }));

  const current = (await ok(await biz.api.get('/api/shifts/current'))).shift;
  expect(current.expectedCash).toBe(3641);
  const closed = await ok(await biz.api.post('/api/shifts/current/close', { data: { countedCash: 3630, note: null, version: current.version } }));
  expect([closed.expectedCash, closed.countedCash, closed.difference]).toEqual([3641, 3630, -11]);
  expect(closed.status).not.toBe('Open');
});

test('DAY-04 and RPT-01 the Z report and the sales report add up the day; voids are left out', async () => {
  const biz = await shop('E2E Day Report');
  const thali = await biz.item('Thali', 441);
  const tea = await biz.item('Tea', 20);
  const cash = await payBill(biz.api, await biz.sell(thali.id));
  await ok(await putBilling(biz.api, { upiId: 'e2eday@okbank' }));
  const upi = await payBill(biz.api, await biz.sell(thali.id), 'UPI');
  const unpaid = await biz.sell(tea.id, 3);
  const voidMe = await biz.sell(tea.id);
  await ok(await biz.api.post(`/api/bills/${voidMe.id}/void`, { data: { reason: 'Wrong order', version: voidMe.version } }));

  const day = await ok(await biz.api.get('/api/reports/day'));
  expect(day.billCount).toBe(3);
  expect(day.total).toBe(441 + 441 + 60);
  expect(day.voidCount).toBe(1);
  expect(day.voidTotal).toBe(20);
  expect(day.unpaidCount).toBe(1);
  expect(day.amountDue).toBe(unpaid.total);
  const byMethod = Object.fromEntries(day.payments.map((p: any) => [p.method, p.amount]));
  expect(byMethod).toMatchObject({ Cash: cash.total, Upi: upi.total });
  expect(day.amountReceived).toBe(882);
  expect(day.items.find((i: any) => i.itemName === 'Tea' || i.name === 'Tea')).toBeTruthy();

  const date = String(day.businessDate);
  const sales = await ok(await biz.api.get(`/api/reports/sales?from=${date}&to=${date}`));
  expect([sales.billCount, sales.total]).toEqual([day.billCount, day.total]);
  expect(sales.netSales).toBe(sales.total - sales.creditTotal);
  expect(sales.payments.map((p: any) => p.method).sort()).toEqual(['Cash', 'Upi']);
  await expectRefused(await biz.api.get('/api/reports/sales?from=2026-13-01&to=2026-13-02'), 400);

  const cashier = await addStaff(biz.api, 'cashier', `E2E Rpt Cash ${uid()}`);
  const till = await apiAs(cashier.email, cashier.password);
  expect((await till.get(`/api/reports/sales?from=${date}&to=${date}`)).status()).toBe(403);
  await till.dispose();
});

test('RPT-02 GST bills CSV, sales CSV and Tally XML download with the day\'s bills', async () => {
  const biz = await shop('E2E Rpt Files');
  await ok(await putStore(biz.api, { gstin: GSTIN }));
  await ok(await putBilling(biz.api, { taxMode: 'Regular', pricesIncludeTax: false }));
  const thali = await biz.item('Thali', 400);
  const bill = await payBill(biz.api, await biz.sell(thali.id));
  const date = String((await ok(await biz.api.get('/api/reports/day'))).businessDate);
  for (const [path, type] of [['gst.csv', 'text/csv'], ['sales.csv', 'text/csv'], ['tally.xml', 'xml']]) {
    const res = await biz.api.get(`/api/reports/${path}?from=${date}&to=${date}`);
    expect(res.status(), path).toBe(200);
    expect(res.headers()['content-type']).toContain(type);
    expect(res.headers()['content-disposition'] ?? '').toContain('attachment');
    const body = await res.text();
    if (path !== 'sales.csv') expect(body, path).toContain(bill.invoiceNumber);
  }
});

test('RPT-04 GSTR-1 JSON and CSV for a month; no month or no GSTIN is refused', async () => {
  const biz = await shop('E2E Rpt Gstr');
  await ok(await putStore(biz.api, { gstin: GSTIN }));
  await ok(await putBilling(biz.api, { taxMode: 'Regular', pricesIncludeTax: false }));
  const thali = await biz.item('Thali', 400);
  await payBill(biz.api, await biz.sell(thali.id));
  const month = String((await ok(await biz.api.get('/api/reports/day'))).businessDate).slice(0, 7);
  const json = await ok(await biz.api.get(`/api/reports/gstr1.json?month=${month}`));
  expect(json.gstin).toBe(GSTIN);
  expect(JSON.stringify(json)).toContain('b2cs');
  expect((await biz.api.get(`/api/reports/gstr1.csv?month=${month}`)).status()).toBe(200);
  await expectRefused(await biz.api.get('/api/reports/gstr1.json'), 400, 'Use month=YYYY-MM.');
  await expectRefused(await biz.api.get('/api/reports/gstr1.json?month=2026-13'), 400, 'Use month=YYYY-MM.');

  const noGstin = await newBusiness('E2E Rpt NoGstin');
  await expectRefused(await noGstin.api.get(`/api/reports/gstr1.json?month=${month}`), 400, 'Add your GSTIN in Store first: GSTR-1 is filed for a GSTIN.');
});

test('STK-02, 03 and 11 bought, used, wasted and counted lines; never below zero; the stock report values', async () => {
  const biz = await newBusiness('E2E Stk Record');
  const milk = await ok(await biz.api.post('/api/stock', { data: { name: 'Milk', unit: 'l', quantity: 0, lowLevel: 5 } }));
  const cashier = await addStaff(biz.api, 'cashier', `E2E Stk Cash ${uid()}`);
  const till = await apiAs(cashier.email, cashier.password);
  const record = (data: Record<string, unknown>) => till.post(`/api/stock/${milk.id}/moves`, { data: { cost: null, note: null, ...data } });
  expect((await ok(await record({ kind: 'Purchase', quantity: 10, cost: 500, supplier: 'Amul' }))).quantity).toBe(10);
  await ok(await record({ kind: 'Used', quantity: 2 }));
  await ok(await record({ kind: 'Waste', quantity: 1, note: 'Spilt' }));
  await ok(await record({ kind: 'Count', quantity: 25 }));
  await expectRefused(await record({ kind: 'Used', quantity: 100 }), 400, 'Only 25 l in stock.');
  await expectRefused(await record({ kind: 'Used', quantity: 0 }), 400, 'Enter a quantity above 0.');
  await expectRefused(await record({ kind: 'Returned', quantity: 1 }), 400, 'Choose purchase, used, waste or count.');

  const item = (await ok(await biz.api.get('/api/stock'))).find((s: any) => s.id === milk.id);
  expect([item.quantity, item.costPerUnit]).toEqual([25, 50]);
  const history = await ok(await biz.api.get(`/api/stock/${milk.id}/moves`));
  const rows = [...history].sort((a: any, b: any) => a.id - b.id).map((m: any) => [m.kind, m.quantityAfter]);
  expect(rows).toEqual([['Purchase', 10], ['Used', 8], ['Waste', 7], ['Count', 25]]);
  expect(history.find((m: any) => m.kind === 'Purchase').supplier).toBe('Amul');

  const today = istDate(0);
  expect((await till.get(`/api/stock/report?from=${today}&to=${today}`)).status()).toBe(403);
  const report = await ok(await biz.api.get(`/api/stock/report?from=${istDate(-6)}&to=${today}`));
  expect([report.purchaseCost, report.wasteValue, report.stockValue]).toEqual([500, 50, 1250]);
  expect(report.suppliers.map((s: any) => s.supplier ?? s.name)).toContain('Amul');
  await till.dispose();
});

test('RES-02, 03 and 04 a table cannot be booked twice within 90 minutes; status moves and undo; kitchen has no access', async () => {
  const biz = await newBusiness('E2E Res Rules');
  const tables = await ok(await biz.api.get('/api/tables'));
  const t6 = tables[5];
  const date = istDate(1);
  const book = (time: string, name: string) => biz.api.post('/api/reservations', {
    data: { customerName: name, phone: null, people: 4, date, time, tableId: t6.id, note: null },
  });
  const first = await ok(await book('20:30', 'Mehta family'));
  await expectRefused(await book('21:30', 'Shah family'), 400, `Table ${t6.tableNumber} is already booked at 20:30 for Mehta family.`);
  await expectRefused(await book('19:01', 'Shah family'), 400, 'is already booked');
  const later = await ok(await book('22:01', 'Shah family'));

  const status = (id: number, s: string) => biz.api.post(`/api/reservations/${id}/status`, { data: { status: s } });
  expect((await ok(await status(first.id, 'Seated'))).status).toBe('Seated');
  await expectRefused(await status(first.id, 'Cancelled'), 400, 'A Seated reservation cannot become Cancelled.');
  await expectRefused(await biz.api.put(`/api/reservations/${first.id}`, {
    data: { customerName: 'Mehta family', phone: null, people: 5, date, time: '20:30', tableId: t6.id, note: null },
  }), 400, 'Only a booked reservation can be changed.');
  expect((await ok(await status(first.id, 'Booked'))).status).toBe('Booked');
  expect((await ok(await status(later.id, 'NoShow'))).status).toBe('NoShow');
  expect((await ok(await status(later.id, 'Booked'))).status).toBe('Booked');
  expect((await ok(await status(later.id, 'Cancelled'))).status).toBe('Cancelled');
  await expectRefused(await status(later.id, 'Lost'), 400, 'Choose booked, seated, cancelled or no-show.');
  const edited = await ok(await biz.api.put(`/api/reservations/${first.id}`, {
    data: { customerName: 'Mehta family', phone: null, people: 6, date, time: '20:30', tableId: t6.id, note: 'Birthday' },
  }));
  expect(edited.people).toBe(6);

  const kitchen = await addStaff(biz.api, 'kitchen', `E2E Res Kitchen ${uid()}`);
  const kitchenApi = await apiAs(kitchen.email, kitchen.password);
  expect((await kitchenApi.get(`/api/reservations?date=${date}`)).status()).toBe(403);
  await kitchenApi.dispose();
});
