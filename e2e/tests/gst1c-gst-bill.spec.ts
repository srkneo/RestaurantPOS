import { test, expect, type Browser } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// GST1c: the printed bill carries the GST details of its tax mode and the Z report shows GST on credit notes.
// The e2e outlet is shared by every spec and bills with No GST (the default), so the checks follow the bill's own
// taxMode and the day report the API returns.

const NOTE = 'Computer-generated bill. No signature needed.';
const TITLE: Record<string, string> = { Regular: 'TAX INVOICE', Composition: 'BILL OF SUPPLY', None: 'BILL' };

async function ownerPage(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page);
  return page;
}

test('GST1c printed bill shows the title, bill number, items and the signature note of its tax mode', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Gst1c Cat ${id}`);
  const item = await addItem(api, { name: `Gst1c Thali ${id}`, price: 210, categoryId: category.id });
  const order = await ok(await api.post('/api/orders', {
    data: { orderType: 'Takeaway', customerName: `Gst1c Ravi ${id}`, clientOrderId: crypto.randomUUID(), items: [{ menuItemId: item.id, quantity: 2 }] },
  }));
  const bill = await ok(await api.post(`/api/orders/${order.orderId}/bill`, { data: {} }));

  const page = await ownerPage(browser);
  await page.goto(`/print/bill/${bill.id}`);
  const receipt = page.getByTestId('bill-receipt');
  await expect(receipt.getByText(TITLE[bill.taxMode], { exact: true })).toBeVisible();
  await expect(receipt.getByText(bill.invoiceNumber, { exact: true })).toBeVisible();
  await expect(receipt.getByText(`Gst1c Thali ${id}`, { exact: true })).toBeVisible();
  if (bill.taxMode === 'None') {
    await expect(receipt.getByText(NOTE, { exact: true })).toHaveCount(0);
    await expect(receipt.getByText('Taxable value', { exact: true })).toHaveCount(0);
  } else {
    await expect(receipt.getByText(NOTE, { exact: true })).toBeVisible();
  }
  await page.context().close();
});

test('GST1c Z report shows GST on credit notes and net GST only when credit notes carried GST (negative when none)', async ({ browser }) => {
  const api = await ownerApi();
  const report = await ok(await api.get('/api/reports/day'));
  const page = await ownerPage(browser);
  await page.goto('/print/day');
  const z = page.getByTestId('day-report');
  await expect(z.getByText('Z REPORT', { exact: true })).toBeVisible();
  const creditGst = Number(report.creditCgst ?? 0) + Number(report.creditSgst ?? 0);
  if (creditGst > 0) {
    await expect(z.getByText('Net GST', { exact: true })).toBeVisible();
    await expect(z.getByText('CGST on credit notes', { exact: true })).toBeVisible();
  } else {
    await expect(z.getByText('Net GST', { exact: true })).toHaveCount(0);
    await expect(z.getByText('CGST on credit notes', { exact: true })).toHaveCount(0);
  }
  await page.context().close();
});
