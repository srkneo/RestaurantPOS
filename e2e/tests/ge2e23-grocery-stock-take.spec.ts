import { test, expect } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, stockOf } from './support/grocery';

// P7-02b (Mahesh, 15 Dec 2026): stock take with a handheld scanner (GTK-01 to GTK-04). A handheld scanner types the barcode
// and presses Enter, so the tests type into the scan box and press Enter the same way.
test.describe('Grocery stock take', () => {
  test('GTK-01 the owner starts a take, scans, fixes a count and posts', async ({ page }) => {
    const shop = await groceryShop('Take Kirana', { stock: true });
    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/stock-take');
    await page.getByRole('button', { name: 'Start stock take' }).click();
    await expect(page.getByRole('heading', { name: 'Stock take 1' })).toBeVisible();

    const box = page.getByLabel('Scan or type a code');
    await expect(box).toBeFocused();
    for (let i = 0; i < 3; i += 1) {
      await box.fill('8901000000057');
      await box.press('Enter');
      await expect(page.getByTestId('retail-take-last')).toContainText(`Detergent 1 kg: +1, counted ${i + 1}`);
    }
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId(`retail-take-line-${shop.p.detergent.id}`)).toContainText('2 pack');

    await box.fill('8901000000019');
    await page.getByLabel('Quantity (empty for 1)').fill('48');
    await box.press('Enter');
    await page.getByRole('button', { name: 'Change the count of Salt 1 kg' }).click();
    await page.getByLabel('Counted Salt 1 kg (pack)').fill('49');
    await page.getByRole('button', { name: 'Save count' }).click();
    const salt = page.getByTestId(`retail-take-line-${shop.p.salt.id}`);
    await expect(salt).toContainText('-1');
    // Nothing changes stock before posting.
    expect(await stockOf(shop.api, shop.p.salt)).toBe(50);

    await page.getByRole('button', { name: 'Post stock take' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Post stock take' }).click();
    await expect(page.getByText(/Stock take 1 posted: 2 products, short ₹/)).toBeVisible();
    expect(await stockOf(shop.api, shop.p.salt)).toBe(49);
    expect(await stockOf(shop.api, shop.p.detergent)).toBe(2);
    // Butter and rice were not counted and stay as they were.
    expect(await stockOf(shop.api, shop.p.butter)).toBe(24);
    const moves = await ok(await shop.api.get(`/api/retail/stock/${shop.p.detergent.id}/moves`));
    expect(moves[0]).toMatchObject({ kind: 'count', quantity: -8, note: 'Stock take 1' });
    await expect(page.getByTestId(/retail-take-\d+/).first()).toContainText('Posted');
  });

  test('GTK-02 a cashier counts blind with a handheld scanner; the manager posts', async ({ page }) => {
    const shop = await groceryShop('Take Blind Kirana', { stock: true });
    const manager = await staffOf(shop, 'manager');
    const keeper = await apiAs(manager.email, manager.password);
    const take = await ok(await keeper.post('/api/retail/stock-takes', { data: {} }));

    const cashier = await staffOf(shop, 'cashier');
    await signIn(page, cashier.email, cashier.password);
    await page.goto('/retail/stock-take');
    const box = page.getByLabel('Scan or type a code');
    await page.getByLabel('Quantity (empty for 1)').fill('20');
    await box.fill('8901000000026');
    await box.press('Enter');
    const butter = page.getByTestId(`retail-take-line-${shop.p.butter.id}`);
    await expect(butter).toContainText('20 piece');
    await expect(page.getByRole('columnheader', { name: 'Stock' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Post stock take' })).toHaveCount(0);
    expect((await (await apiAs(cashier.email, cashier.password)).post(`/api/retail/stock-takes/${take.id}/post`, { data: { zeroUncounted: false } })).status()).toBe(403);

    const posted = await ok(await keeper.post(`/api/retail/stock-takes/${take.id}/post`, { data: { zeroUncounted: false } }));
    expect(posted.less).toBe(1);
    expect(await stockOf(shop.api, shop.p.butter)).toBe(20);
  });

  test('GTK-03 a category take can set what nobody counted to 0', async () => {
    const shop = await groceryShop('Take Category Kirana', { stock: true });
    for (const key of ['salt', 'rice'] as const) {
      const product = await ok(await shop.api.get(`/api/retail/products/${shop.p[key].id}`));
      await ok(await shop.api.put(`/api/retail/products/${product.id}`, { data: { ...product, category: 'Staples' } }));
    }
    const take = await ok(await shop.api.post('/api/retail/stock-takes', { data: { category: 'staples' } }));
    expect(take).toMatchObject({ category: 'Staples', notCounted: 2 });
    await expectRefused(await shop.api.post(`/api/retail/stock-takes/${take.id}/scan`, { data: { code: '8901000000026' } }), 400,
      'Butter 100 g is not in Staples, so it is not part of this stock take.');
    await ok(await shop.api.post(`/api/retail/stock-takes/${take.id}/scan`, { data: { code: '8901000000064', quantity: 5 } }));
    const posted = await ok(await shop.api.post(`/api/retail/stock-takes/${take.id}/post`, { data: { zeroUncounted: true } }));
    expect(posted.zeroed).toBe(1);
    expect(await stockOf(shop.api, shop.p.salt)).toBe(0);
    expect(await stockOf(shop.api, shop.p.rice)).toBe(5);
    expect(await stockOf(shop.api, shop.p.butter)).toBe(24);
  });

  test('GTK-04 one open take, closed takes and wrong scans are refused (negative)', async () => {
    const shop = await groceryShop('Take Refuse Kirana', { stock: true });
    const take = await ok(await shop.api.post('/api/retail/stock-takes', { data: {} }));
    await expectRefused(await shop.api.post('/api/retail/stock-takes', { data: {} }), 409,
      'Stock take 1 is still open. Post it or cancel it before starting another.');
    await expectRefused(await shop.api.post(`/api/retail/stock-takes/${take.id}/post`, { data: { zeroUncounted: false } }), 400,
      'Count at least one product before posting.');
    await expectRefused(await shop.api.post(`/api/retail/stock-takes/${take.id}/scan`, { data: { code: 'SUG1' } }), 400,
      'Type the kg of Sugar loose you counted, for example 0.750.');
    await expectRefused(await shop.api.post(`/api/retail/stock-takes/${take.id}/scan`, { data: { code: '0000000000000' } }), 404,
      'No product has this barcode or short code.');
    await ok(await shop.api.post(`/api/retail/stock-takes/${take.id}/cancel`));
    await expectRefused(await shop.api.post(`/api/retail/stock-takes/${take.id}/scan`, { data: { code: 'DET1' } }), 400,
      'Stock take 1 was cancelled. Start a new one to count again.');
    expect(await stockOf(shop.api, shop.p.detergent)).toBe(10);

    const other = await groceryShop('Take Other Kirana');
    expect((await other.api.get(`/api/retail/stock-takes/${take.id}`)).status()).toBe(404);
  });
});
