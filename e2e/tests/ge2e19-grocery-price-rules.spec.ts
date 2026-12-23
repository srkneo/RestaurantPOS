import { test, expect, type Browser } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, scan, payOnScreen, changeProduct, quote, total, type Shop } from './support/grocery';

// P6-05b (Mahesh, 15 Dec 2026): the owner's price rules at the grocery counter (GPRC-01 to GPRC-04).
// A rule lowers the price of one product, a category or a brand; the counter uses the lowest price, never above the MRP.

type Staff = { email: string; password: string };

// The shop's day in India, n days from today, as yyyy-mm-dd.
// The shop's day in India: until 4 AM it is still the day before.
const dayIn = (n: number) => new Date(Date.now() + (n * 24 + 1.5) * 3_600_000).toISOString().slice(0, 10);

async function counterOf(browser: Browser, staff: Staff) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, staff.email, staff.password);
  await page.goto('/retail/billing');
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeVisible({ timeout: 10_000 });
  return page;
}
// Salt (MRP 28, sells at 25) and Rice (MRP 450, sells at 420) go on the Staples shelf.
async function staples(shop: Shop) {
  await ok(await changeProduct(shop.api, shop.p.salt, { category: 'Staples', brand: 'Tata' }));
  await ok(await changeProduct(shop.api, shop.p.rice, { category: 'Staples', brand: 'India Gate' }));
}
const rule = (data: Record<string, unknown>) => ({ scope: 'product', kind: 'percent', isActive: true, ...data });

test.describe('Grocery owner price rules', () => {
  test('GPRC-01 the owner takes 10% off a category on screen; the counter bills the lower price', async ({ page, browser }) => {
    const shop = await groceryShop('Rule Kirana');
    await staples(shop);

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/price-rules');
    await page.getByRole('button', { name: 'Add price rule' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Rule name').fill('Staples week');
    await dialog.getByLabel('Rule for').selectOption({ label: 'A whole category' });
    await dialog.getByLabel('Category').fill('Staples');
    await dialog.getByLabel('Percent off the MRP').fill('10');
    await dialog.getByRole('button', { name: 'Save rule' }).click();
    await expect(page.getByText('Staples week saved.')).toBeVisible();
    const row = page.getByRole('row', { name: /Staples week/ });
    await expect(row).toContainText('Category: Staples');
    await expect(row).toContainText('2 products now');
    await expect(row).toContainText('10% off MRP');
    await expect(row).toContainText('Running today');

    // Rice: 10% off 450 is 405, below 420. Salt: 10% off 28 is 25.20, not below 25, so salt stays at 25.
    await page.goto('/retail/products');
    await expect(page.getByTestId(`retail-product-today-${shop.p.rice.id}`)).toHaveText('Today ₹405.00 (Staples week)');
    await expect(page.getByTestId(`retail-product-today-${shop.p.salt.id}`)).toHaveCount(0);

    const counter = await counterOf(browser, await staffOf(shop, 'cashier'));
    await scan(counter, '8901000000064');
    await expect(total(counter)).toHaveText('₹405.00');
    await scan(counter, '8901000000019');
    await expect(total(counter)).toHaveText('₹430.00');
    const receipt = await payOnScreen(counter, { cash: 500 });
    await expect(receipt).toContainText('₹430.00');
  });

  test('GPRC-02 a fixed price for one product starts on its first day and stops when switched off', async () => {
    const shop = await groceryShop('Rule Fixed');
    const later = await ok(await shop.api.post('/api/retail/price-rules', {
      data: rule({ name: 'Butter deal', productId: shop.p.butter.id, kind: 'fixed', price: 52, startsOn: dayIn(2) }),
    }));
    expect(later.state).toBe('later');
    expect((await quote(shop.api, [[shop.p.butter, 2]])).total).toBe(112);

    const now = await ok(await shop.api.put(`/api/retail/price-rules/${later.id}`, {
      data: rule({ name: 'Butter deal', productId: shop.p.butter.id, kind: 'fixed', price: 52, startsOn: dayIn(0) }),
    }));
    expect(now.state).toBe('on');
    expect((await quote(shop.api, [[shop.p.butter, 2]])).total).toBe(104);
    const scanned = await ok(await shop.api.get('/api/retail/products/code/8901000000026'));
    expect(scanned.todayPrice).toBe(52);
    expect(scanned.priceRule).toBe('Butter deal');

    const off = await ok(await shop.api.put(`/api/retail/price-rules/${later.id}`, {
      data: rule({ name: 'Butter deal', productId: shop.p.butter.id, kind: 'fixed', price: 52, isActive: false }),
    }));
    expect(off.state).toBe('off');
    expect((await quote(shop.api, [[shop.p.butter, 2]])).total).toBe(112);
  });

  test('GPRC-03 the lowest of two rules wins and a brand rule reaches only that brand', async () => {
    const shop = await groceryShop('Rule Lowest');
    await staples(shop);
    await ok(await shop.api.post('/api/retail/price-rules', { data: rule({ name: 'Staples 5', scope: 'category', category: 'staples', percent: 5 }) }));
    await ok(await shop.api.post('/api/retail/price-rules', { data: rule({ name: 'India Gate 8', scope: 'brand', brand: 'India Gate', percent: 8 }) }));
    // Rice: 5% off is 427.50 (above 420, no change); 8% off is 414. Salt is Tata, so only the 5% rule could touch it: 26.60 > 25.
    const bill = await quote(shop.api, [[shop.p.rice, 1], [shop.p.salt, 1]]);
    expect(bill.total).toBe(439);
    const groups = await ok(await shop.api.get('/api/retail/price-rules/groups'));
    expect(groups.categories).toContain('Staples');
    expect(groups.brands).toEqual(expect.arrayContaining(['India Gate', 'Tata']));
  });

  test('GPRC-04 cashiers cannot see or add rules, and rules never raise a price (negative)', async ({ browser }) => {
    const shop = await groceryShop('Rule Guard');
    const cashier = await staffOf(shop, 'cashier');
    const cashierApi = await apiAs(cashier.email, cashier.password);
    await expectRefused(await cashierApi.get('/api/retail/price-rules'), 403);
    await expectRefused(await cashierApi.post('/api/retail/price-rules', { data: rule({ name: 'Mine', productId: shop.p.salt.id, percent: 20 }) }), 403);

    await expectRefused(await shop.api.post('/api/retail/price-rules', {
      data: rule({ name: 'Raise', productId: shop.p.salt.id, kind: 'fixed', price: 27 }),
    }), 400, 'Rules only lower prices.');
    await expectRefused(await shop.api.post('/api/retail/price-rules', {
      data: rule({ name: 'Too much', productId: shop.p.salt.id, kind: 'fixed', price: 30 }),
    }), 400, "can't be more than the MRP");
    await expectRefused(await shop.api.post('/api/retail/price-rules', {
      data: rule({ name: 'Flat staples', scope: 'category', category: 'Staples', kind: 'fixed', price: 20 }),
    }), 400, 'A fixed price works for one product only.');
    await expectRefused(await shop.api.post('/api/retail/price-rules', {
      data: rule({ name: 'Half off', productId: shop.p.salt.id, percent: 95 }),
    }), 400, 'at most 90% off the MRP');
    await expectRefused(await shop.api.post('/api/retail/price-rules', {
      data: rule({ name: 'Back to front', productId: shop.p.salt.id, percent: 20, startsOn: dayIn(3), endsOn: dayIn(1) }),
    }), 400, "The last day can't be before the first day.");
    await expectRefused(await shop.api.put('/api/retail/price-rules/999999', { data: rule({ name: 'Ghost', productId: shop.p.salt.id, percent: 20 }) }), 404);

    // The cashier's counter still sells salt at 25, and the rules page tells the cashier it is not theirs.
    const counter = await counterOf(browser, cashier);
    await scan(counter, '8901000000019');
    await expect(total(counter)).toHaveText('₹25.00');
    await counter.goto('/retail/price-rules');
    await expect(counter.getByRole('button', { name: 'Add price rule' })).toHaveCount(0);
  });
});
