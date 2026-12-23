import { test, expect } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, stockOf } from './support/grocery';

// P7-03b (Mahesh, 15 Dec 2026): grocery wastage (GWST-01 to GWST-03). Every write-off has a kind of loss (expired,
// damaged, lost, own use, other) and its value at cost on the day; the wastage screen adds them up.
test.describe('Grocery wastage', () => {
  test('GWST-01 the owner writes off goods and sees them by kind', async ({ page }) => {
    const shop = await groceryShop('Waste Kirana', { stock: true });
    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/wastage');
    await expect(page.getByText('Nothing was written off on these days.')).toBeVisible();

    await page.getByRole('button', { name: 'Write off goods' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Barcode or short code').fill('DET1');
    await dialog.getByLabel('Barcode or short code').press('Enter');
    await expect(dialog.getByTestId('retail-waste-product')).toContainText('Detergent 1 kg');
    await dialog.getByLabel('Damaged quantity (Pack)').fill('2');
    await dialog.getByLabel('Reason').fill('Leaking');
    await expect(dialog.getByLabel('Kind of loss')).toHaveValue('damaged');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Detergent 1 kg: 2 Pack written off (Damaged).')).toBeVisible();
    expect(await stockOf(shop.api, shop.p.detergent)).toBe(8);

    // The stock screen asks for the kind of loss too; a picked kind needs no typed reason.
    await page.goto('/retail/stock');
    await page.getByTestId(`retail-stock-${shop.p.butter.id}`).getByRole('button', { name: 'Damage of Butter 100 g' }).click();
    const damage = page.getByRole('dialog', { name: 'Damage of Butter 100 g' });
    await damage.getByLabel('Damaged quantity (Piece)').fill('3');
    await damage.getByLabel('Kind of loss').selectOption('expired');
    await damage.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Butter 100 g: 3 Piece taken out as damaged.')).toBeVisible();

    await page.goto('/retail/wastage');
    // 2 x 110 + 3 x 48 at cost.
    await expect(page.getByTestId('retail-waste-total')).toHaveText('Written off at cost: ₹364.00, entries: 2');
    await expect(page.getByTestId('retail-waste-kind-damaged')).toContainText('₹220.00');
    await expect(page.getByTestId('retail-waste-kind-expired')).toContainText('₹144.00');
    await page.getByLabel('Kind of loss to show').selectOption('expired');
    await page.getByRole('button', { name: 'Show', exact: true }).click();
    await expect(page.getByTestId('retail-waste-total')).toHaveText('Written off at cost: ₹144.00, entries: 1');
    await expect(page.getByTestId(`retail-waste-top-${shop.p.butter.id}`)).toContainText('3 Piece');

    const csv = await shop.api.get('/api/retail/wastage/csv');
    expect(csv.status()).toBe(200);
    const text = await csv.text();
    expect(text.split('\n')[0]).toBe('Date,Product,Quantity,Unit,Reason,Note,Value at cost,By');
    expect(text).toContain(',Detergent 1 kg,2,pack,Damaged,Leaking,220.00,');
    expect(text).toContain('Total,,,,,,364.00,');
  });

  test('GWST-02 the value stays at the cost of the day', async () => {
    const shop = await groceryShop('Waste Cost Kirana', { stock: true });
    await ok(await shop.api.post(`/api/retail/stock/${shop.p.rice.id}/damage`, { data: { quantity: 1, reason: 'lost', note: null } }));
    const product = await ok(await shop.api.get(`/api/retail/products/${shop.p.rice.id}`));
    await ok(await shop.api.put(`/api/retail/products/${product.id}`, { data: { ...product, costPrice: 400 } }));
    const report = await ok(await shop.api.get('/api/retail/wastage'));
    expect(report).toMatchObject({ count: 1, value: 380 });
    expect(report.rows[0]).toMatchObject({ reason: 'lost', quantity: 1, value: 380, note: null });
    const moves = await ok(await shop.api.get(`/api/retail/stock/${shop.p.rice.id}/moves`));
    expect(moves[0]).toMatchObject({ kind: 'damage', reason: 'lost', costValue: 380 });
  });

  test('GWST-03 wrong kinds, long ranges and cashiers are refused (neg)', async () => {
    const shop = await groceryShop('Waste Checks Kirana', { stock: true });
    const salt = shop.p.salt.id;
    await expectRefused(await shop.api.post(`/api/retail/stock/${salt}/damage`, { data: { quantity: 1, reason: 'gift' } }), 400,
      'Pick a reason: expired, damaged, lost, own use or other.');
    await expectRefused(await shop.api.post(`/api/retail/stock/${salt}/damage`, { data: { quantity: 1, reason: 'other', note: ' ' } }), 400,
      'Say what happened when the reason is Other.');
    await expectRefused(await shop.api.get('/api/retail/wastage?reason=gift'), 400, 'Pick a reason: expired, damaged, lost, own use or other.');
    await expectRefused(await shop.api.get('/api/retail/wastage?from=2026-01-01&to=2026-12-31'), 400, 'Pick at most 92 days.');
    expect(await stockOf(shop.api, shop.p.salt)).toBe(50);

    const cashier = await staffOf(shop, 'cashier');
    const counter = await apiAs(cashier.email, cashier.password);
    expect((await counter.get('/api/retail/wastage')).status()).toBe(403);
    expect((await counter.post(`/api/retail/stock/${salt}/damage`, { data: { quantity: 1, reason: 'expired' } })).status()).toBe(403);
    const manager = await staffOf(shop, 'manager');
    const keeper = await apiAs(manager.email, manager.password);
    await ok(await keeper.post(`/api/retail/stock/${salt}/damage`, { data: { quantity: 2, reason: 'own', note: 'Staff tea' } }));
    expect(await ok(await keeper.get('/api/retail/wastage?reason=own'))).toMatchObject({ count: 1, value: 40 });
  });
});
