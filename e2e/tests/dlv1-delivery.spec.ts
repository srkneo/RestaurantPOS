import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, signIn, uid } from './support/pos';

// DLV1 (Mahesh, 13 Dec 2026): the owner turns on delivery; the cashier places a delivery order with a mobile and address,
// the next order for that mobile fills the address by itself, and the bill carries it. Settings are put back afterwards.
test('DLV1 delivery order with a mobile and address, and the last address fills in', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const before = await ok(await api.get('/api/admin/settings'));
  try {
    expect((await api.put('/api/admin/settings', { data: { ...before, deliveryEnabled: true } })).status()).toBe(200);
    const category = await addCategory(api, `Dlv Cat ${id}`);
    const dish = `Dlv Thali ${id}`;
    await addItem(api, { name: dish, price: 150, categoryId: category.id, sortOrder: 1 });
    const mobile = `9${String(Date.now()).slice(-9)}`;
    const address = `${id} Station Road, Anand`;

    await signIn(page);
    await page.goto('/pos?type=Delivery');
    await expect(page.getByRole('button', { name: 'Delivery', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await addOnPos(page, dish);
    await page.getByLabel('Mobile (10 digits)').fill(mobile);
    await page.getByLabel('Customer name').fill(`Dlv Asha ${id}`);

    // Negative: no address, no order.
    await page.getByRole('button', { name: 'Place order', exact: true }).click();
    await expect(page.getByText("Enter the customer's name, 10-digit mobile and address for delivery.")).toBeVisible();

    await page.getByLabel('Delivery address').fill(address);
    const [placed] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Place order', exact: true }).click(),
    ]);
    expect(placed.status(), await placed.text()).toBe(200);
    const orderId = (await placed.json()).orderId;
    const order = await ok(await api.get(`/api/orders/${orderId}`));
    expect(order.orderType).toBe('Delivery');
    expect(order.deliveryAddress).toBe(address);

    const bill = await ok(await api.post(`/api/orders/${orderId}/bill`, { data: {} }));
    expect(bill.orderLabel).toBe('Delivery');
    expect(bill.deliveryAddress).toBe(address);

    // Next order for the same mobile: the address and name fill in.
    await page.goto('/pos?type=Delivery');
    const phone = page.getByLabel('Mobile (10 digits)');
    await phone.fill(`+91 ${mobile}`);
    await phone.blur();
    await expect(page.getByLabel('Delivery address')).toHaveValue(address);
    await expect(page.getByLabel('Customer name')).toHaveValue(`Dlv Asha ${id}`);

    // Negative: a bad number is refused by the server too.
    const bad = await api.get('/api/orders/last-address?phone=12345');
    expect(bad.status()).toBe(400);
  } finally {
    expect((await api.put('/api/admin/settings', { data: before })).status()).toBe(200);
  }
});
