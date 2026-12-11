import { test, expect, type Browser, type Page } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// GST1a2: Customer GST details on the bill window (GSTIN, name, address) and Billed to on the printed bill.
// The e2e outlet bills with No GST (the default), so the server refuses a customer GSTIN there; the name and
// address are saved and printed.

async function ownerPage(browser: Browser) {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    window.open = (() => null) as typeof window.open;
  });
  const page = await context.newPage();
  await signIn(page);
  return page;
}

async function unpaidBill(id: string) {
  const api = await ownerApi();
  const category = await addCategory(api, `Gst Cat ${id}`);
  const item = await addItem(api, { name: `Gst Thali ${id}`, price: 220, categoryId: category.id });
  const order = await ok(await api.post('/api/orders', {
    data: { orderType: 'Takeaway', customerName: `Gst Ravi ${id}`, clientOrderId: crypto.randomUUID(), items: [{ menuItemId: item.id, quantity: 1 }] },
  }));
  const bill = await ok(await api.post(`/api/orders/${order.orderId}/bill`, { data: {} }));
  return { order, bill };
}

async function openBill(page: Page, token: number | string) {
  await page.goto('/orders');
  const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: String(token), exact: true }) });
  await row.getByRole('button', { name: 'Bill', exact: true }).click();
  return page.getByRole('dialog');
}

const buyerSaved = (page: Page, billId: number) => page.waitForResponse(
  (r) => new URL(r.url()).pathname === `/api/bills/${billId}/buyer` && r.request().method() === 'PUT');

test('GST1a2 name and address saved from the bill window print as Billed to', async ({ browser }) => {
  const id = uid();
  const { order, bill } = await unpaidBill(id);
  const page = await ownerPage(browser);
  const dialog = await openBill(page, order.tokenNumber);
  await dialog.getByRole('button', { name: 'Customer GST details', exact: true }).click();
  await dialog.getByLabel('Customer or company name').fill(`Gst Traders ${id}`);
  await dialog.getByLabel('Customer address').fill(`12 Station Road ${id}, Anand`);
  const [res] = await Promise.all([buyerSaved(page, bill.id), dialog.getByRole('button', { name: 'Save GST details' }).click()]);
  expect(res.status(), await res.text()).toBe(200);
  await expect(dialog.getByText(`Billed to: Gst Traders ${id}`)).toBeVisible();

  await page.goto(`/print/bill/${bill.id}`);
  await expect(page.getByText(`Billed to: Gst Traders ${id}`)).toBeVisible();
  await expect(page.getByText(`12 Station Road ${id}, Anand`)).toBeVisible();
});

test('GST1a2 a wrong GSTIN is stopped on the screen and a No GST bill refuses a customer GSTIN (negative)', async ({ browser }) => {
  const id = uid();
  const { order, bill } = await unpaidBill(id);
  const page = await ownerPage(browser);
  const dialog = await openBill(page, order.tokenNumber);
  await dialog.getByRole('button', { name: 'Customer GST details', exact: true }).click();
  await dialog.getByLabel('Customer GSTIN').fill('24ABC');
  await dialog.getByRole('button', { name: 'Save GST details' }).click();
  await expect(dialog.getByText('Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM.')).toBeVisible();

  await dialog.getByLabel('Customer GSTIN').fill('24AAACC1206D1ZM');
  await dialog.getByLabel('Customer or company name').fill(`Gst Shah ${id}`);
  await dialog.getByLabel('Customer address').fill('Anand');
  const [res] = await Promise.all([buyerSaved(page, bill.id), dialog.getByRole('button', { name: 'Save GST details' }).click()]);
  if (bill.taxMode === 'None') {
    expect(res.status(), await res.text()).toBe(400);
    await expect(dialog.getByText('This bill has no GST, so a customer GSTIN cannot be added.')).toBeVisible();
  } else {
    expect(res.status(), await res.text()).toBe(200);
    await expect(dialog.getByText('GSTIN 24AAACC1206D1ZM')).toBeVisible();
  }
});
