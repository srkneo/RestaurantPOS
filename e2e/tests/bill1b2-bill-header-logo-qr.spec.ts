import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// BILL1b2: the owner writes a bill header on the Store page (a 3-line header is refused) and turns on Print the logo on
// bills and Print a QR for the bill on WhatsApp in Billing settings; the printed bill shows the logo, both header lines
// and the QR. With the QR switched off again the bill has no QR. Shared e2e outlet: header, switches and logo are put back.

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const QR_WORDS = 'Scan to get this bill on your phone';

let api: APIRequestContext | undefined;
let hadLogo = true;

test.afterAll(async () => {
  if (!api) return;
  const store = await ok(await api.get('/api/admin/store'));
  await ok(await api.put('/api/admin/store', { data: { ...store, receiptHeader: '' } }));
  const billing = await ok(await api.get('/api/admin/billing-settings'));
  await ok(await api.put('/api/admin/billing-settings', { data: { ...billing, logoOnBill: false, billQrOnBill: false } }));
  if (!hadLogo) await api.delete('/api/admin/store/logo');
});

async function saveStore(page: Page) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/admin/store') && r.request().method() === 'PUT'),
    page.getByRole('button', { name: 'Save', exact: true }).first().click(),
  ]);
  return res;
}

test('BILL1b2 owner sets the bill header, logo and WhatsApp bill QR; the printed bill shows them; a 3-line header is refused', async ({ browser }) => {
  const id = uid();
  api = await ownerApi();
  const before = await ok(await api.get('/api/admin/store'));
  hadLogo = !!before.hasLogo;
  const upload = await api.post('/api/admin/store/logo', { multipart: { file: { name: 'logo.png', mimeType: 'image/png', buffer: PNG_1X1 } } });
  expect(upload.status(), await upload.text()).toBe(204);
  expect((await api.get('/api/store/logo')).status()).toBe(200);

  const page = await (await browser.newContext()).newPage();
  await signIn(page);

  // Store page: a 3-line header is refused with the server's message, 2 lines are saved.
  await page.goto('/admin/store');
  await expect(page.getByRole('heading', { name: 'Store profile' })).toBeVisible();
  const header = page.getByLabel('Bill header (under the address)');
  await header.fill(`Open 8 am ${id}\nLine two ${id}\nLine three ${id}`);
  const refused = await saveStore(page);
  expect(refused.status(), await refused.text()).toBe(400);
  await expect(page.getByText('The bill header can have at most 2 lines of 48 characters.')).toBeVisible();
  await header.fill(`Open 8 am ${id}\nInstagram @b${id}`);
  const saved = await saveStore(page);
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await expect(page.getByText('Store profile saved.')).toBeVisible();

  // Billing settings: both switches on.
  await page.goto('/admin/billing');
  const logoSwitch = page.getByLabel('Print the logo on bills');
  const qrSwitch = page.getByLabel('Print a QR for the bill on WhatsApp');
  await expect(logoSwitch).toBeVisible();
  if (!(await logoSwitch.isChecked())) await logoSwitch.click();
  if (!(await qrSwitch.isChecked())) await qrSwitch.click();
  const [billingRes] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/admin/billing-settings') && r.request().method() === 'PUT'),
    page.getByRole('button', { name: 'Save', exact: true }).first().click(),
  ]);
  expect(billingRes.ok(), await billingRes.text()).toBeTruthy();
  await expect(page.getByText('Billing settings saved.')).toBeVisible();

  // A paid bill made now carries the header; the print page shows logo, header lines and the QR.
  const category = await addCategory(api, `Bill1b2 Cat ${id}`);
  const tea = await addItem(api, { name: `Bill1b2 Tea ${id}`, price: 30, categoryId: category.id });
  const order = await ok(await api.post('/api/orders', {
    data: {
      orderType: 'Takeaway', customerName: `Bill1b2 Guest ${id}`, clientOrderId: crypto.randomUUID(),
      items: [{ menuItemId: tea.id, quantity: 2 }],
    },
  }));
  const bill = await ok(await api.post(`/api/orders/${order.orderId}/bill`, { data: {} }));
  const paid = await ok(await api.post(`/api/bills/${bill.id}/payments`, { data: { method: 'Cash', amount: Number(bill.total), version: bill.version } }));
  expect(paid.store.header).toBe(`Open 8 am ${id}\nInstagram @b${id}`);

  await page.goto(`/print/bill/${bill.id}`);
  let receipt = page.getByTestId('bill-receipt');
  await expect(receipt.getByRole('img', { name: 'Logo' })).toBeVisible();
  await expect(receipt.getByText(`Open 8 am ${id}`)).toBeVisible();
  await expect(receipt.getByText(`Instagram @b${id}`)).toBeVisible();
  await expect(receipt.getByText(QR_WORDS, { exact: true })).toBeVisible();
  await expect(receipt.getByRole('img', { name: QR_WORDS })).toBeVisible();

  // Negative: with the QR switched off the same bill prints no QR (the logo stays).
  const current = await ok(await api.get('/api/admin/billing-settings'));
  await ok(await api.put('/api/admin/billing-settings', { data: { ...current, billQrOnBill: false } }));
  await page.goto(`/print/bill/${bill.id}`);
  receipt = page.getByTestId('bill-receipt');
  await expect(receipt.getByText(`Bill1b2 Tea ${id}`)).toBeVisible();
  await expect(receipt.getByText(QR_WORDS, { exact: true })).toHaveCount(0);
  await expect(receipt.getByRole('img', { name: 'Logo' })).toBeVisible();
  await page.context().close();
});
