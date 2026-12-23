import { test, expect, type Browser } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, scan, payOnScreen, changeProduct, addProduct, ean13, qtyOf, total, type Shop } from './support/grocery';

// P6-04b (Mahesh, 15 Dec 2026): PLU codes and the weighing scale's barcodes at the grocery counter (GSCL-01 to GSCL-04).
// A scale label is 13 digits: the shop's start (20 to 29), the PLU in 5 digits, grams or paise in 5 digits, a check digit.

type Staff = { email: string; password: string };
const label = (prefix: string, plu: number, value: number) => ean13(`${prefix}${String(plu).padStart(5, '0')}${String(value).padStart(5, '0')}`);

async function counterOf(browser: Browser, staff: Staff) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, staff.email, staff.password);
  await page.goto('/retail/billing');
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeVisible({ timeout: 10_000 });
  return page;
}
// Sugar loose (kg, ₹44) gets PLU 101.
async function sugarPlu(shop: Shop) {
  await ok(await changeProduct(shop.api, shop.p.sugar, { plu: 101 }));
}

test.describe('Grocery PLU codes and weighing scale labels', () => {
  test('GSCL-01 the owner gives a PLU and switches scale labels on; the counter bills the kg on the label', async ({ page, browser }) => {
    const shop = await groceryShop('Scale Kirana');
    const cashier = await staffOf(shop, 'cashier');

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/products');
    const row = page.getByTestId(`retail-product-${shop.p.sugar.id}`);
    await row.getByRole('button', { name: 'Edit' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('PLU (scale code)').fill('101');
    await dialog.getByRole('button', { name: 'Save product' }).click();
    await expect(row).toContainText('SUG1 · PLU 101');

    await page.getByText('Weighing scale labels').click();
    await page.getByLabel('Read barcodes printed by the weighing scale').check();
    await expect(page.getByTestId('retail-scale-example')).toHaveText(`Example: ${label('21', 101, 750)} is PLU 101 with 750 g.`);
    await page.getByRole('button', { name: 'Save scale settings' }).click();
    await expect(page.getByText('Scale label settings saved.')).toBeVisible();

    const counter = await counterOf(browser, cashier);
    await scan(counter, label('21', 101, 750));
    await expect(qtyOf(counter, 'Sugar loose')).toHaveValue('0.75');
    await expect(total(counter)).toHaveText('₹33.00');
    // A second label of the same item adds up; typing the PLU adds 1 kg.
    await scan(counter, label('21', 101, 1250));
    await expect(qtyOf(counter, 'Sugar loose')).toHaveValue('2');
    await scan(counter, '101');
    await expect(qtyOf(counter, 'Sugar loose')).toHaveValue('3');
    await expect(total(counter)).toHaveText('₹132.00');
    await payOnScreen(counter, { cash: 132 });
  });

  test('GSCL-02 price labels give the kg for the price on the label', async ({ browser }) => {
    const shop = await groceryShop('Scale Price');
    await sugarPlu(shop);
    await ok(await shop.api.put('/api/retail/settings', { data: { scaleLabels: true, scalePrefix: '26', scaleValue: 'price' } }));
    const counter = await counterOf(browser, await staffOf(shop, 'cashier'));
    // ₹33.00 of sugar at ₹44 a kg is 0.750 kg.
    await scan(counter, label('26', 101, 3300));
    await expect(qtyOf(counter, 'Sugar loose')).toHaveValue('0.75');
    await expect(total(counter)).toHaveText('₹33.00');
  });

  test('GSCL-03 a bad label says why and adds nothing; labels off reads it as an ordinary code (negative)', async ({ browser }) => {
    const shop = await groceryShop('Scale Bad');
    await sugarPlu(shop);
    await ok(await changeProduct(shop.api, shop.p.butter, { plu: 202 }));
    const counter = await counterOf(browser, await staffOf(shop, 'cashier'));

    // Off by default: the label is just an unknown code.
    await scan(counter, label('21', 101, 750));
    await expect(counter.getByText(`Nothing found for ${label('21', 101, 750)}.`)).toBeVisible();

    await ok(await shop.api.put('/api/retail/settings', { data: { scaleLabels: true } }));
    await counter.reload();
    await expect(counter.getByLabel('Scan barcode or type code or name')).toBeVisible({ timeout: 10_000 });
    await scan(counter, label('21', 404, 750));
    await expect(counter.getByText('No product has PLU 404. Add the PLU to the product under Grocery products.')).toBeVisible();
    await scan(counter, label('21', 202, 2));
    await expect(counter.getByText("Butter 100 g is sold by piece, not by kg, so it can't come from a scale label.")).toBeVisible();
    const good = label('21', 101, 750);
    const damaged = good.slice(0, 12) + String((Number(good[12]) + 1) % 10);
    await scan(counter, damaged);
    await expect(counter.getByText("This scale label's barcode is damaged. Check the last digit, or type the PLU and the weight.")).toBeVisible();
    await expect(counter.getByTestId(`retail-line-${shop.p.sugar.id}`)).toHaveCount(0);
  });

  test('GSCL-04 PLU and scale settings are checked on the server (negative)', async () => {
    const shop = await groceryShop('Scale Rules');
    await sugarPlu(shop);
    await expectRefused(await changeProduct(shop.api, shop.p.rice, { plu: 101 }), 409, 'PLU 101 is already used by Sugar loose.');
    await expectRefused(await changeProduct(shop.api, shop.p.rice, { plu: 0 }), 400, 'The PLU must be a number from 1 to 99999.');
    await expectRefused(await shop.api.put('/api/retail/settings', { data: { scalePrefix: '19' } }), 400, 'Scale labels must start with two digits from 20 to 29.');
    await expectRefused(await shop.api.put('/api/retail/settings', { data: { scaleValue: 'count' } }), 400, 'Choose what the scale prints after the PLU: weight or price.');
    const cashier = await staffOf(shop, 'cashier');
    const api = await apiAs(cashier.email, cashier.password);
    await expectRefused(await api.put('/api/retail/settings', { data: { scaleLabels: true } }), 403);
    await expectRefused(await api.get(`/api/retail/products/scale/${label('21', 101, 750)}`), 404, 'Scale labels are switched off. The owner can switch them on under Grocery products.');
    // Another shop's PLU is not found here.
    const other = await groceryShop('Scale Other');
    await ok(await other.api.put('/api/retail/settings', { data: { scaleLabels: true } }));
    const tomato = await addProduct(other.api, { name: 'Tomato loose', mrp: 40, sellingPrice: 40, gstRate: 0, unit: 'kg', plu: 101 });
    expect(tomato.id).toBeGreaterThan(0);
    expect(await ok(await api.get('/api/retail/products?q=Tomato'))).toEqual([]);
    await ok(await shop.api.put('/api/retail/settings', { data: { scaleLabels: true } }));
    const found = await ok(await api.get(`/api/retail/products/scale/${label('21', 101, 750)}`));
    expect(found.product.name).toBe('Sugar loose');
    expect(found.quantity).toBe(0.75);
  });
});
