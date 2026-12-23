import { test, expect } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, stockOf } from './support/grocery';

// P7-04b (Mahesh, 15 Dec 2026): grocery batches and expiry (GBAT-01 to GBAT-03). Supplier bill lines carry a batch
// number and expiry date; the shop sells the oldest expiry first; the Expiry screen lists what is past its date or
// close to it, and expired batches are written off as wastage.
const day = (fromToday: number) => new Date(Date.now() + fromToday * 86400000).toISOString().slice(0, 10);

test.describe('Grocery batches and expiry', () => {
  test('GBAT-01 a bill brings a batch, the Expiry screen lists it and an expired batch is written off', async ({ page }) => {
    const shop = await groceryShop('Expiry Kirana', { stock: true });
    await ok(await shop.api.post('/api/retail/purchases', { data: {
      supplier: 'Shree Dairy', billNo: 'SD-1', billDate: day(-1), note: null,
      lines: [{ productId: shop.p.butter.id, quantity: 10, costPrice: 48, mrp: null, batchNo: 'BT-1', expiryDate: day(4) }],
    } }));
    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/expiry');
    const butter = page.locator('[data-testid^="retail-expiry-row-"]', { hasText: 'Butter 100 g' });
    await expect(butter).toContainText('BT-1');
    await expect(butter).toContainText('Expiring soon');
    await expect(butter).toContainText('10 Piece');
    await expect(butter).toContainText('₹480.00');
    await expect(butter).toContainText('Shree Dairy');
    await expect(page.getByTestId('retail-expiry-summary')).toContainText('Expiring within 30 days: 1 batches, ₹480.00 at cost');

    // A batch for detergent already on the shelf, past its date.
    await page.getByRole('button', { name: 'Add batch for stock on shelf' }).click();
    const add = page.getByRole('dialog');
    await add.getByLabel('Barcode or short code').fill('DET1');
    await add.getByLabel('Barcode or short code').press('Enter');
    await expect(add.getByTestId('retail-batch-product')).toContainText('Not in a batch: 10 Pack');
    await add.getByLabel('Batch number').fill('D-OLD');
    await add.getByLabel('Expiry date').fill(day(-3));
    await add.getByLabel('Quantity in this batch (Pack)').fill('4');
    await add.getByRole('button', { name: 'Save batch' }).click();
    const detergent = page.locator('[data-testid^="retail-expiry-row-"]', { hasText: 'Detergent 1 kg' });
    await expect(detergent).toContainText('Expired');
    await expect(detergent).toContainText('Typed in the shop');
    await expect(page.getByTestId('retail-expiry-summary')).toContainText('Expired: 1 batches, ₹440.00 at cost');

    await detergent.getByRole('button', { name: 'Write off Detergent 1 kg' }).click();
    const off = page.getByRole('dialog');
    await expect(off.getByLabel('Kind of loss')).toHaveValue('expired');
    await off.getByRole('button', { name: 'Write off' }).click();
    await expect(page.getByText('Detergent 1 kg: 4 Pack written off (Expired).')).toBeVisible();
    expect(await stockOf(shop.api, shop.p.detergent)).toBe(6);
    await expect(page.getByTestId('retail-expiry-summary')).toContainText('Expired: 0 batches');

    const waste = await ok(await shop.api.get('/api/retail/wastage?reason=expired'));
    expect(waste).toMatchObject({ count: 1, value: 440 });
    expect(waste.rows[0].note).toContain('Batch D-OLD');
  });

  test('GBAT-02 the oldest expiry is sold first', async () => {
    const shop = await groceryShop('Fefo Kirana', { stock: true });
    const salt = shop.p.salt.id;
    await ok(await shop.api.post('/api/retail/purchases', { data: {
      supplier: 'Shree Traders', billNo: 'ST-1', billDate: day(-1), note: null,
      lines: [{ productId: salt, quantity: 10, costPrice: 20, mrp: null, batchNo: 'S-OLD', expiryDate: day(10) }],
    } }));
    await ok(await shop.api.post('/api/retail/purchases', { data: {
      supplier: 'Shree Traders', billNo: 'ST-2', billDate: day(-1), note: null,
      lines: [{ productId: salt, quantity: 20, costPrice: 20, mrp: null, batchNo: 'S-NEW', expiryDate: day(200) }],
    } }));
    // 50 from the shop's first bill + 30 = 80; counting 25 leaves only the newest batch's stock, part of it.
    const take = await ok(await shop.api.post(`/api/retail/stock/${salt}/count`, { data: { counted: 25 } }));
    expect(take).toBeTruthy();
    const info = await ok(await shop.api.get(`/api/retail/batches/product/${salt}`));
    const left = Object.fromEntries(info.batches.map((b: { batchNo: string; left: number }) => [b.batchNo, b.left]));
    expect(left).toEqual({ 'S-OLD': 5, 'S-NEW': 20 });
    expect(info.notInBatch).toBe(0);
  });

  test('GBAT-03 wrong batches and cashiers are refused (neg)', async () => {
    const shop = await groceryShop('Batch Checks Kirana', { stock: true });
    const rice = shop.p.rice.id;
    const bill = (line: Record<string, unknown>) => shop.api.post('/api/retail/purchases', { data: {
      supplier: 'Shree Traders', billNo: 'ST-9', billDate: day(-1), note: null, lines: [{ productId: rice, quantity: 1, costPrice: 380, mrp: null, ...line }],
    } });
    await expectRefused(await bill({ batchNo: 'R9' }), 400, 'Line 1: type the expiry date of batch R9.');
    await expectRefused(await bill({ expiryDate: day(-30) }), 400, 'Line 1: the expiry date');
    await expectRefused(await bill({ expiryDate: day(4000) }), 400, 'is more than 10 years away. Check the pack.');
    expect(await stockOf(shop.api, shop.p.rice)).toBe(5);
    await expectRefused(await shop.api.post('/api/retail/batches', { data: { productId: rice, batchNo: 'R1', expiryDate: day(30), quantity: 9 } }), 400,
      'Only 5 of Rice 5 kg are not in a batch yet.');
    await expectRefused(await shop.api.get('/api/retail/batches?days=400'), 400, 'Pick 0 to 365 days.');

    const cashier = await staffOf(shop, 'cashier');
    const counter = await apiAs(cashier.email, cashier.password);
    expect((await counter.get('/api/retail/batches')).status()).toBe(403);
    expect((await counter.post('/api/retail/batches', { data: { productId: rice, expiryDate: day(30), quantity: 1 } })).status()).toBe(403);
  });
});
