import { test, expect, type Browser, type APIRequestContext } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid, uniquePhone } from './support/pos';

// BILL1a3: a paid bill of a loyalty guest prints Points earned and the balance; a bill without a guest prints no points.
// The e2e outlet bills with No GST; loyalty is set to 100 rupees a point here and turned off again after the test.

let api: APIRequestContext;

test.afterAll(async () => {
  await ok(await api.put('/api/customers/settings', { data: { enabled: false, rupeesPerPoint: 100, pointValue: 1 } }));
});

async function ownerPage(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page);
  return page;
}

test('BILL1a3 paid bill of a loyalty guest prints the points earned and the balance; no guest, no points line', async ({ browser }) => {
  const id = uid();
  api = await ownerApi();
  await ok(await api.put('/api/customers/settings', { data: { enabled: true, rupeesPerPoint: 100, pointValue: 1 } }));
  const phone = uniquePhone('9');
  await ok(await api.post('/api/customers', { data: { name: `Bill1a3 Asha ${id}`, phone, consent: true } }));
  const category = await addCategory(api, `Bill1a3 Cat ${id}`);
  const thali = await addItem(api, { name: `Bill1a3 Thali ${id}`, price: 250, categoryId: category.id });

  async function paidBill(customerPhone: string | null) {
    const order = await ok(await api.post('/api/orders', {
      data: {
        orderType: 'Takeaway', customerName: `Bill1a3 Guest ${id}`, customerPhone, clientOrderId: crypto.randomUUID(),
        items: [{ menuItemId: thali.id, quantity: 2 }],
      },
    }));
    const bill = await ok(await api.post(`/api/orders/${order.orderId}/bill`, { data: {} }));
    return ok(await api.post(`/api/bills/${bill.id}/payments`, { data: { method: 'Cash', amount: Number(bill.total), version: bill.version } }));
  }

  const guestBill = await paidBill(phone);
  const earned = Math.floor(Number(guestBill.total) / 100);
  expect(earned).toBeGreaterThan(0);
  expect(guestBill.pointsEarned).toBe(earned);
  expect(guestBill.pointsBalance).toBe(earned);
  const page = await ownerPage(browser);
  await page.goto(`/print/bill/${guestBill.id}`);
  let receipt = page.getByTestId('bill-receipt');
  await expect(receipt.getByText(`Points earned: ${earned}, balance: ${earned}`, { exact: true })).toBeVisible();

  // Negative: a bill without a guest's mobile number prints no points line.
  const plainBill = await paidBill(null);
  await page.goto(`/print/bill/${plainBill.id}`);
  receipt = page.getByTestId('bill-receipt');
  await expect(receipt.getByText('Paid by Cash', { exact: true })).toBeVisible();
  await expect(receipt.getByText(/^Points earned/)).toHaveCount(0);
  await page.context().close();
});
