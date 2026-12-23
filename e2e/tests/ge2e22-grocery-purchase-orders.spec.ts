import { test, expect } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, stockOf } from './support/grocery';

// P7-01b (Mahesh, 15 Dec 2026): purchase orders (GPO-01 to GPO-04). The owner orders from the low-stock list, shares the
// order on WhatsApp, and receives the goods against it as supplier bills.
const today = () => new Date().toISOString().slice(0, 10);

test.describe('Grocery purchase orders', () => {
  test('GPO-01 the owner fills an order from low stock, saves it and shares it', async ({ page }) => {
    const shop = await groceryShop('PO Kirana', { stock: true });
    // Salt: 50 in stock from Shree Traders; at a reorder level of 60 it is low and fills to 120.
    await ok(await shop.api.put(`/api/retail/stock/${shop.p.salt.id}/reorder`, { data: { level: 60 } }));

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/purchase-orders');
    await page.getByRole('button', { name: 'New order' }).click();
    await page.getByLabel('Supplier', { exact: true }).fill('Shree Traders');
    await page.getByLabel("Supplier's mobile (for WhatsApp)").fill('98250 12345');
    await page.getByRole('button', { name: 'Add low-stock products' }).click();
    await expect(page.getByText('1 low-stock products added.')).toBeVisible();
    const line = page.getByTestId(`retail-order-line-${shop.p.salt.id}`);
    await expect(line.getByLabel('Quantity of Salt 1 kg')).toHaveValue('70');
    await expect(line.getByLabel('Cost price of Salt 1 kg')).toHaveValue('20');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByRole('heading', { name: 'PO-1 · Shree Traders' })).toBeVisible();
    await expect(page.getByTestId('retail-order-status')).toContainText('Draft');

    await page.getByRole('button', { name: 'Send to supplier' }).click();
    await expect(page.getByTestId('retail-order-status')).toContainText('Sent');
    await expect(page.getByLabel('Order text')).toHaveValue(/Purchase order PO-1\nTo: Shree Traders\n1\. Salt 1 kg: 70 pack/);
    await expect(page.getByRole('link', { name: 'Open in WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/919825012345\?text=Purchase%20order%20PO-1/);

    // What is now on order is taken off the next suggestion.
    const rows = await ok(await shop.api.get('/api/retail/purchase-orders/suggest'));
    expect(rows.find((r: { productId: number }) => r.productId === shop.p.salt.id)).toBeUndefined();
  });

  test('GPO-02 goods come in two deliveries; stock and cost come in with each supplier bill', async ({ page }) => {
    const shop = await groceryShop('PO Receive Kirana', { stock: true });
    const order = await ok(await shop.api.post('/api/retail/purchase-orders', { data: {
      supplier: 'Patel Distributors', lines: [{ productId: shop.p.rice.id, quantity: 10, costPrice: 380 }, { productId: shop.p.sugar.id, quantity: 25 }],
    } }));
    await ok(await shop.api.post(`/api/retail/purchase-orders/${order.id}/send`));

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/purchase-orders');
    await page.getByRole('button', { name: `Open PO-${order.number} from Patel Distributors` }).click();
    await page.getByRole('button', { name: 'Goods received' }).click();
    await page.getByLabel('Bill number').fill('PD/77');
    await page.getByLabel('Quantity of Rice 5 kg that came').fill('6');
    await page.getByLabel('Cost price of Rice 5 kg').fill('375');
    await page.getByLabel('Quantity of Sugar loose that came').fill('');
    await page.getByRole('button', { name: 'Save supplier bill' }).click();
    await expect(page.getByText('Bill PD/77 from Patel Distributors saved: ₹2250.00.')).toBeVisible();
    await expect(page.getByTestId('retail-order-status')).toContainText('Part received');
    expect(await stockOf(shop.api, shop.p.rice)).toBe(11);

    await ok(await shop.api.post(`/api/retail/purchase-orders/${order.id}/receive`, { data: {
      billNo: 'PD/81', billDate: today(), lines: [{ productId: shop.p.rice.id, quantity: 4, costPrice: 375 }, { productId: shop.p.sugar.id, quantity: 25, costPrice: 38 }],
    } }));
    const done = await ok(await shop.api.get(`/api/retail/purchase-orders/${order.id}`));
    expect(done.status).toBe('received');
    expect(done.deliveries.map((d: { billNo: string }) => d.billNo)).toEqual(['PD/77', 'PD/81']);
    expect(await stockOf(shop.api, shop.p.sugar)).toBe(25);
    const bills = await ok(await shop.api.get('/api/retail/purchases?q=patel'));
    expect(bills).toHaveLength(2);
  });

  test('GPO-03 wrong deliveries and people other than the owner or manager are refused (negative)', async () => {
    const shop = await groceryShop('PO Refuse Kirana', { stock: true });
    const order = await ok(await shop.api.post('/api/retail/purchase-orders', { data: {
      supplier: 'Shree Traders', lines: [{ productId: shop.p.salt.id, quantity: 20 }],
    } }));
    await expectRefused(await shop.api.post(`/api/retail/purchase-orders/${order.id}/receive`, { data: {
      billNo: 'ST/2001', lines: [{ productId: shop.p.butter.id, quantity: 1, costPrice: 40 }],
    } }), 400, 'Line 1: this product is not on the order. Enter it as a separate supplier bill.');
    // ST/1001 was the opening stock bill: it can't come in again through the order.
    await expectRefused(await shop.api.post(`/api/retail/purchase-orders/${order.id}/receive`, { data: {
      billNo: 'st/1001', lines: [{ productId: shop.p.salt.id, quantity: 20, costPrice: 20 }],
    } }), 409, /already entered/);
    await expectRefused(await shop.api.post('/api/retail/purchase-orders', { data: {
      supplier: 'Shree Traders', supplierPhone: '12345', lines: [{ productId: shop.p.salt.id, quantity: 1 }],
    } }), 400, "Type the supplier's 10-digit mobile number, or leave it empty.");
    expect(await stockOf(shop.api, shop.p.salt)).toBe(50);

    const cashier = await staffOf(shop, 'cashier');
    const counter = await apiAs(cashier.email, cashier.password);
    expect((await counter.get('/api/retail/purchase-orders')).status()).toBe(403);
    expect((await counter.post(`/api/retail/purchase-orders/${order.id}/close`)).status()).toBe(403);
    const manager = await staffOf(shop, 'manager');
    const keeper = await apiAs(manager.email, manager.password);
    expect((await ok(await keeper.get('/api/retail/purchase-orders'))).length).toBe(1);
  });

  test('GPO-04 closing keeps what came; an order with nothing received is cancelled', async ({ page }) => {
    const shop = await groceryShop('PO Close Kirana', { stock: true });
    const part = await ok(await shop.api.post('/api/retail/purchase-orders', { data: {
      supplier: 'Shree Traders', lines: [{ productId: shop.p.detergent.id, quantity: 12, costPrice: 110 }],
    } }));
    await ok(await shop.api.post(`/api/retail/purchase-orders/${part.id}/receive`, { data: {
      billNo: 'ST/3001', billDate: today(), lines: [{ productId: shop.p.detergent.id, quantity: 5, costPrice: 110 }],
    } }));
    const empty = await ok(await shop.api.post('/api/retail/purchase-orders', { data: {
      supplier: 'Shree Traders', lines: [{ productId: shop.p.butter.id, quantity: 12 }],
    } }));

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/purchase-orders');
    await page.getByRole('button', { name: `Open PO-${part.number} from Shree Traders` }).click();
    await page.getByRole('button', { name: 'Close order' }).click();
    await expect(page.getByText("What came stays in stock. The rest won't be expected any more.")).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close order' }).click();
    await expect(page.getByTestId('retail-order-status')).toContainText('Closed');
    expect(await stockOf(shop.api, shop.p.detergent)).toBe(15);

    expect((await ok(await shop.api.post(`/api/retail/purchase-orders/${empty.id}/close`))).status).toBe('cancelled');
    await expectRefused(await shop.api.post(`/api/retail/purchase-orders/${empty.id}/close`), 400, 'This order is already closed.');
    expect(await ok(await shop.api.get('/api/retail/purchase-orders'))).toEqual([]);
  });
});
