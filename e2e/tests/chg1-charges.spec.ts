import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, signIn, uid } from './support/pos';

// CHG1 (Mahesh, 13 Dec 2026): the owner sets a packing and a delivery charge; a delivery bill includes both, the cashier
// can remove one for one bill, and dine-in never gets them. Settings are put back afterwards.
test('CHG1 packing and delivery charges on a delivery bill', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const before = await ok(await api.get('/api/admin/settings'));
  try {
    // Negative: out of range is refused.
    expect((await api.put('/api/admin/settings', { data: { ...before, packingCharge: 600 } })).status()).toBe(400);
    expect((await api.put('/api/admin/settings', {
      data: { ...before, deliveryEnabled: true, takeawayEnabled: true, packingCharge: 10, deliveryCharge: 30 },
    })).status()).toBe(200);
    const category = await addCategory(api, `Chg Cat ${id}`);
    const dish = `Chg Thali ${id}`;
    const item = await addItem(api, { name: dish, price: 150, categoryId: category.id, sortOrder: 1 });

    await signIn(page);
    await page.goto('/pos?type=Delivery');
    await addOnPos(page, dish);
    await page.getByLabel('Mobile (10 digits)').fill(`9${String(Date.now()).slice(-9)}`);
    await page.getByLabel('Customer name').fill(`Chg Asha ${id}`);
    await page.getByLabel('Delivery address').fill(`${id} Station Road, Anand`);
    const [placed] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Place order', exact: true }).click(),
    ]);
    expect(placed.status(), await placed.text()).toBe(200);
    const orderId = (await placed.json()).orderId;

    await page.getByRole('button', { name: 'Bill & pay' }).click();
    await expect(page.getByLabel('Packing charge (₹)')).toBeVisible();
    await page.getByLabel('Packing charge (₹)').fill('0');
    const [billed] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === `/api/orders/${orderId}/bill` && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Make bill', exact: true }).click(),
    ]);
    expect(billed.status(), await billed.text()).toBe(201);
    const bill = await billed.json();
    expect(bill.packingCharge).toBe(0);
    expect(bill.deliveryCharge).toBe(30);
    await expect(page.getByTestId('bill-delivery-line')).toContainText('30');
    await expect(page.getByTestId('bill-packing-line')).toHaveCount(0);

    // Negative: a takeaway bill refuses a delivery charge.
    const takeaway = await ok(await api.post('/api/orders', {
      data: { orderType: 'Takeaway', customerName: 'Chg Guest ' + id, items: [{ menuItemId: item.id, quantity: 1 }], clientOrderId: crypto.randomUUID() },
    }));
    const refused = await api.post(`/api/orders/${takeaway.orderId}/bill`, { data: { deliveryCharge: 20 } });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).message).toBe('A delivery charge is only for delivery orders.');
  } finally {
    expect((await api.put('/api/admin/settings', { data: before })).status()).toBe(200);
  }
});
