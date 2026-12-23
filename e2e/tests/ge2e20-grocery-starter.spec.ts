import { test, expect, type APIRequestContext } from '@playwright/test';
import { ok, platformApi, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused, newBusiness } from './support/biz';
import { groceryShop, staffOf, quote, type Product } from './support/grocery';

// P6-06b (Mahesh, 15 Dec 2026): starter products, the price sheet and grocery demo data (GSTR-01 to GSTR-05).
// The starter list has about 270 common products in 15 groups; they come in switched off until the owner checks the prices.

const HEADER = 'Id,Name,Local name,Category,Unit,GST %,MRP,Selling price,Cost price,On sale';

async function find(api: APIRequestContext, name: string): Promise<Product> {
  const list: Product[] = await ok(await api.get(`/api/retail/products?all=true&q=${encodeURIComponent(name)}`));
  const product = list.find((p) => p.name === name);
  expect(product, name).toBeTruthy();
  return product as Product;
}

test.describe('Grocery starter products', () => {
  test('GSTR-01 the owner adds the Dal and pulses group on screen; the products come in switched off', async ({ page }) => {
    const shop = await groceryShop('Starter Kirana', { products: [] });
    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/products');
    await page.getByText('Starter products', { exact: true }).click();
    const panel = page.getByTestId('retail-starter');
    await panel.getByLabel(/Dal and pulses/).check();
    await panel.getByRole('button', { name: 'Add products' }).click();
    await expect(page.getByText('Added 16 products (0 already in your store). They are not on sale until you check the prices.')).toBeVisible();
    await expect(panel.getByText('16 products, 16 in your store')).toBeVisible();

    const toor = await find(shop.api, 'Toor dal loose');
    expect(toor).toMatchObject({ isActive: false, unit: 'kg', mrp: 160, sellingPrice: 160, hsn: '0713', localName: 'તુવેર દાળ છૂટી' });
    await expect(page.getByTestId(`retail-product-${toor.id}`)).toContainText('Toor dal loose');

    // Adding the same group again adds nothing; the cashier cannot find products that are not on sale.
    await panel.getByLabel(/Dal and pulses/).check();
    await panel.getByRole('button', { name: 'Add products' }).click();
    await expect(page.getByText('Your store already has every product of these groups. Nothing was added.')).toBeVisible();
    const cashier = await staffOf(shop, 'cashier');
    const counter = await apiAs(cashier.email, cashier.password);
    expect(await ok(await counter.get('/api/retail/products?q=Toor'))).toEqual([]);
  });

  test('GSTR-02 the owner fills the price sheet and uploads it; the products go on sale at the new price', async ({ page }) => {
    const shop = await groceryShop('Sheet Kirana', { products: [] });
    expect(await ok(await shop.api.post('/api/retail/starter/import', { data: { groups: ['dal'] } }))).toEqual({ added: 16, skipped: 0 });
    const sheet = await shop.api.get('/api/retail/products/price-sheet.csv?waiting=true');
    expect(sheet.status()).toBe(200);
    const text = (await sheet.text()).replace(/^﻿/, '');
    expect(text.split(/\r?\n/)[0]).toBe(HEADER);
    expect(text).toContain('તુવેર દાળ છૂટી');

    const toor = await find(shop.api, 'Toor dal loose');
    const moong = await find(shop.api, 'Moong dal loose');
    const filled = [HEADER,
      `${toor.id},Toor dal loose,,Dal and pulses,kg,0,160,150,138,yes`,
      `${moong.id},Moong dal loose,,Dal and pulses,kg,0,"₹120.00",115,,yes`].join('\r\n');

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/products');
    await page.getByText('Starter products', { exact: true }).click();
    await page.getByLabel('Upload filled sheet').setInputFiles({ name: 'grocery-prices-to-check.csv', mimeType: 'text/csv', buffer: Buffer.from(filled, 'utf-8') });
    await expect(page.getByText('Prices saved for 2 products. 2 rows of the sheet are on sale.')).toBeVisible();

    expect(await find(shop.api, 'Toor dal loose')).toMatchObject({ isActive: true, sellingPrice: 150, costPrice: 138 });
    const bill = await quote(shop.api, [[toor, 2], [moong, 1]]);
    expect(bill.lines.map((l) => l.price)).toEqual([150, 115]);
    expect(bill.total).toBe(415);
  });

  test('GSTR-03 a sheet with a bad row is refused on screen and nothing changes (negative)', async ({ page }) => {
    const shop = await groceryShop('Bad Sheet Kirana', { products: [] });
    await ok(await shop.api.post('/api/retail/starter/import', { data: { groups: ['dal'] } }));
    const toor = await find(shop.api, 'Toor dal loose');
    const moong = await find(shop.api, 'Moong dal loose');
    const filled = [HEADER, `${toor.id},Toor dal loose,,,kg,0,160,150,,yes`, `${moong.id},Moong dal loose,,,kg,0,120,130,,yes`, '99999,Nothing,,,kg,0,10,10,,yes'].join('\n');

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/products');
    await page.getByText('Starter products', { exact: true }).click();
    await page.getByLabel('Upload filled sheet').setInputFiles({ name: 'prices.csv', mimeType: 'text/csv', buffer: Buffer.from(filled, 'utf-8') });
    const alert = page.getByTestId('retail-starter').getByRole('alert');
    await expect(alert).toContainText('Nothing was changed. Fix these rows and upload the sheet again.');
    await expect(alert).toContainText('Row 3: The selling price cannot be more than the MRP.');
    await expect(alert).toContainText('Row 4: No product of this store has Id 99999.');
    expect(await find(shop.api, 'Toor dal loose')).toMatchObject({ isActive: false, sellingPrice: 160 });

    await expectRefused(await shop.api.post('/api/retail/products/price-sheet', { data: { csv: '' } }), 400,
      'The file is empty. Download the price sheet, fill it in Excel and upload it again.');
    await expectRefused(await shop.api.post('/api/retail/starter/import', { data: { groups: [] } }), 400, 'Pick at least one group of products.');
    await expectRefused(await shop.api.post('/api/retail/starter/import', { data: { groups: ['toys'] } }), 400, 'There is no group of starter products called toys.');
  });

  test('GSTR-04 a cashier cannot add starter products or use the price sheet (negative)', async () => {
    const shop = await groceryShop('Cashier Starter Kirana', { products: [] });
    const cashier = await staffOf(shop, 'cashier');
    const api = await apiAs(cashier.email, cashier.password);
    expect((await api.get('/api/retail/starter')).status()).toBe(403);
    expect((await api.post('/api/retail/starter/import', { data: { groups: ['dal'] } })).status()).toBe(403);
    expect((await api.get('/api/retail/products/price-sheet.csv')).status()).toBe(403);
    expect((await api.post('/api/retail/products/price-sheet', { data: { csv: HEADER } })).status()).toBe(403);
    const groups: Array<{ key: string; added: number }> = await ok(await shop.api.get('/api/retail/starter'));
    expect(groups).toHaveLength(15);
    expect(groups.every((g) => g.added === 0)).toBe(true);
  });

  test('GSTR-05 the platform fills an empty grocery store with demo data at sample prices', async () => {
    const store = await newBusiness('Demo Kirana', { type: 'grocery' });
    const restaurant = await newBusiness('Demo Thali', { type: 'restaurant' });
    const platform = await platformApi();
    try {
      expect(await ok(await platform.post(`/api/platform/tenants/${store.id}/grocery-demo`))).toEqual({ categories: 15, items: 269, orders: 0 });
      expect(await find(store.api, 'Tata Salt 1 kg')).toMatchObject({ isActive: true, mrp: 28, sellingPrice: 26, localName: 'ટાટા મીઠું 1 કિલો' });
      await expectRefused(await platform.post(`/api/platform/tenants/${store.id}/grocery-demo`), 409, 'This store already has products or bills.');
      await expectRefused(await platform.post(`/api/platform/tenants/${restaurant.id}/grocery-demo`), 400, 'Grocery demo data is only for a grocery store.');
      await expectRefused(await platform.post(`/api/platform/tenants/${store.id}/demo`), 400, 'This is a grocery store.');
    } finally {
      await platform.dispose();
    }
    expect((await store.api.post(`/api/platform/tenants/${store.id}/grocery-demo`)).status()).toBe(403);
  });
});
