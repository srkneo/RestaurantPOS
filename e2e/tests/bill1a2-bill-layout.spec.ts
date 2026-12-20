import { test, expect, type Browser } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// BILL1a2: the printed bill shows the cashier, Total qty and the add-on under the dish; Paid by UPI only once paid.
// A takeaway order made by the owner through the API (so no waiter line); the e2e outlet bills with No GST.

async function ownerPage(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page);
  return page;
}

test('BILL1a2 printed bill shows cashier, Total qty, the add-on under the dish and Paid by UPI only after payment', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Bill1a2 Cat ${id}`);
  const pizza = await addItem(api, { name: `Bill1a2 Pizza ${id}`, price: 200, categoryId: category.id });
  const chai = await addItem(api, { name: `Bill1a2 Chai ${id}`, price: 20, categoryId: category.id });
  const options = await ok(await api.put(`/api/admin/menu/items/${pizza.id}/options`, {
    data: { variants: [], addOns: [{ name: 'Extra cheese', price: 30 }] },
  }));
  const cheese = options.addOns.find((a: { name: string }) => a.name === 'Extra cheese');
  const order = await ok(await api.post('/api/orders', {
    data: {
      orderType: 'Takeaway', customerName: `Bill1a2 Ravi ${id}`, clientOrderId: crypto.randomUUID(),
      items: [{ menuItemId: pizza.id, quantity: 2, addOnIds: [cheese.id] }, { menuItemId: chai.id, quantity: 1 }],
    },
  }));
  const bill = await ok(await api.post(`/api/orders/${order.orderId}/bill`, { data: {} }));

  const page = await ownerPage(browser);
  await page.goto(`/print/bill/${bill.id}`);
  let receipt = page.getByTestId('bill-receipt');
  await expect(receipt.getByText(`Bill1a2 Pizza ${id}`, { exact: true })).toBeVisible();
  await expect(receipt.getByText('+ Extra cheese (+30.00)', { exact: true })).toBeVisible();
  await expect(receipt.getByText('Total qty: 3', { exact: true })).toBeVisible();
  if (bill.cashierName) await expect(receipt.getByText(bill.cashierName, { exact: true })).toBeVisible();
  // Negative: a takeaway has no waiter, an unpaid bill has no Paid by line, no discount means no You saved.
  await expect(receipt.getByText('Waiter', { exact: true })).toHaveCount(0);
  await expect(receipt.getByText(/^Paid by/)).toHaveCount(0);
  await expect(receipt.getByText(/^You saved/)).toHaveCount(0);

  await ok(await api.post(`/api/bills/${bill.id}/payments`, { data: { method: 'upi', amount: Number(bill.total), version: bill.version } }));
  await page.reload();
  receipt = page.getByTestId('bill-receipt');
  await expect(receipt.getByText('Paid by UPI', { exact: true })).toBeVisible();
  await expect(receipt.getByText(/card/i)).toHaveCount(0);
  await page.context().close();
});
