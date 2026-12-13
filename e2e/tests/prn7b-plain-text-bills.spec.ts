import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { BASE_URL, addCategory, addItem, addStaff, ok, ownerApi, signIn, uid } from './support/pos';

// PRN7b: the owner turns on Print logo and pictures on bills in Billing settings (off by default, saved per business);
// a cashier cannot change it (403). A bill's QR texts (for plain-text printing) need the POS address (400 without).
// Shared e2e outlet: the switch is put back off afterwards.

const SWITCH = 'Print logo and pictures on bills';
let api: APIRequestContext | undefined;

test.afterAll(async () => {
  if (!api) return;
  const billing = await ok(await api.get('/api/admin/billing-settings'));
  await ok(await api.put('/api/admin/billing-settings', { data: { ...billing, picturesOnBill: false } }));
});

test('PRN7b owner turns on Print logo and pictures on bills; a cashier gets 403; QR texts need the POS address', async ({ browser }) => {
  const id = uid();
  api = await ownerApi();
  const start = await ok(await api.get('/api/admin/billing-settings'));
  await ok(await api.put('/api/admin/billing-settings', { data: { ...start, picturesOnBill: false } }));
  expect((await ok(await api.get('/api/print-settings'))).picturesOnBill).toBe(false);

  const page = await (await browser.newContext()).newPage();
  await signIn(page);
  await page.goto('/admin/billing');
  const box = page.getByLabel(SWITCH);
  await expect(box).toBeVisible();
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(box).toBeChecked();
  const [saved] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/admin/billing-settings') && r.request().method() === 'PUT'),
    page.getByRole('button', { name: 'Save', exact: true }).first().click(),
  ]);
  expect(saved.status(), await saved.text()).toBe(200);
  await expect(page.getByText('Billing settings saved.')).toBeVisible();
  expect((await ok(await api.get('/api/print-settings'))).picturesOnBill).toBe(true);
  await page.reload();
  await expect(page.getByLabel(SWITCH)).toBeChecked();

  // Negative: a cashier cannot change it, and nothing changes.
  const cashier = await addStaff(api, 'cashier', `Prn7b Cashier ${id}`);
  const cashierApi = await request.newContext({ baseURL: BASE_URL });
  expect((await cashierApi.post('/api/auth/login', { data: { email: cashier.email, password: cashier.password } })).ok()).toBeTruthy();
  const billing = await ok(await api.get('/api/admin/billing-settings'));
  const refused = await cashierApi.put('/api/admin/billing-settings', { data: { ...billing, picturesOnBill: false } });
  expect(refused.status()).toBe(403);
  expect((await ok(await api.get('/api/print-settings'))).picturesOnBill).toBe(true);

  // A bill's QR texts: the four fields with the POS address, 400 without a web address.
  const category = await addCategory(api, `Prn7b Cat ${id}`);
  const tea = await addItem(api, { name: `Prn7b Tea ${id}`, price: 40, categoryId: category.id });
  const order = await ok(await api.post('/api/orders', {
    data: {
      orderType: 'Takeaway', customerName: `Prn7b Guest ${id}`, clientOrderId: crypto.randomUUID(),
      items: [{ menuItemId: tea.id, quantity: 1 }],
    },
  }));
  const bill = await ok(await api.post(`/api/orders/${order.orderId}/bill`, { data: {} }));
  const texts = await ok(await cashierApi.get(`/api/bills/${bill.id}/qr-texts?origin=${encodeURIComponent(BASE_URL)}`));
  expect(Object.keys(texts).sort()).toEqual(['billLink', 'feedback', 'review', 'upi']);
  const bad = await cashierApi.get(`/api/bills/${bill.id}/qr-texts?origin=${encodeURIComponent('javascript:alert(1)')}`);
  expect(bad.status(), await bad.text()).toBe(400);
  await cashierApi.dispose();
});
