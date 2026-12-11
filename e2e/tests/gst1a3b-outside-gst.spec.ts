import { test, expect, type Browser } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, signIn, uid } from './support/pos';

// GST1a3b: Outside GST on the dish form with a tag in the owner menu list, and the Specified premises switch in
// Billing settings (shown only with Regular GST). The e2e outlet bills with No GST (the default) and is shared by
// every spec, so nothing here saves a tax mode: the switch is only looked at and the refused save changes nothing.

async function ownerPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await signIn(page);
  return page;
}

test('GST1a3b a dish ticked Outside GST is saved and tagged in the menu list', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Gst Bar ${id}`);
  const dish = `Gst Beer ${id}`;
  await addItem(api, { name: dish, price: 250, categoryId: category.id, sortOrder: 1 });

  const page = await ownerPage(browser);
  await page.goto('/admin/menu');
  await page.getByLabel('Search items').fill(dish);
  const row = page.getByRole('row', { name: new RegExp(dish) });
  await expect(row.getByText('Outside GST', { exact: true })).toHaveCount(0);
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Outside GST (alcohol, state VAT)').click();
  await expect(dialog.getByText('Billed on its own bill without GST.', { exact: false })).toBeVisible();
  const [saved] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/admin/menu/items/') && r.request().method() === 'PUT'),
    dialog.getByRole('button', { name: 'Save' }).click(),
  ]);
  expect(saved.status(), await saved.text()).toBe(200);
  await expect(row.getByText('Outside GST', { exact: true })).toBeVisible();

  const items = await ok(await api.get('/api/admin/menu/items'));
  expect(items.find((x: { name: string }) => x.name === dish)?.outsideGst).toBe(true);
});

test('GST1a3b Specified premises shows only with Regular GST and the server refuses it without Regular (negative)', async ({ browser }) => {
  const api = await ownerApi();
  const current = await ok(await api.get('/api/admin/billing-settings'));
  const refused = await api.put('/api/admin/billing-settings', { data: { ...current, taxMode: 'None', specifiedPremises: true } });
  const refusedText = await refused.text();
  expect(refused.status(), refusedText).toBe(400);
  expect(refusedText).toContain('Specified premises needs the tax mode Regular.');
  const after = await ok(await api.get('/api/admin/billing-settings'));
  expect(after.taxMode).toBe(current.taxMode);
  expect(after.specifiedPremises).toBe(current.specifiedPremises);

  const page = await ownerPage(browser);
  await page.goto('/admin/billing');
  await expect(page.getByRole('heading', { name: 'Billing settings' })).toBeVisible();
  const tax = page.getByLabel('GST', { exact: true });
  const premises = page.getByLabel('Specified premises (hotel room tariff above Rs 7,500 a day)');
  if (current.taxMode !== 'Regular') await expect(premises).toHaveCount(0);
  await tax.selectOption('Regular');
  await expect(premises).toBeVisible();
  await tax.selectOption('Composition');
  await expect(premises).toHaveCount(0);
});

test('GST1a3b an order mixing an outside-GST dish with a GST dish bills together only at a No GST outlet (negative at GST outlets)', async () => {
  const id = uid();
  const api = await ownerApi();
  const settings = await ok(await api.get('/api/admin/billing-settings'));
  const category = await addCategory(api, `Gst Mix ${id}`);
  const beer = await addItem(api, { name: `Gst Mix Beer ${id}`, price: 250, categoryId: category.id, outsideGst: true });
  const thali = await addItem(api, { name: `Gst Mix Thali ${id}`, price: 220, categoryId: category.id });
  const order = await ok(await api.post('/api/orders', {
    data: {
      orderType: 'Takeaway', customerName: `Gst Mix Ravi ${id}`, clientOrderId: crypto.randomUUID(),
      items: [{ menuItemId: beer.id, quantity: 1 }, { menuItemId: thali.id, quantity: 1 }],
    },
  }));
  const res = await api.post(`/api/orders/${order.orderId}/bill`, { data: {} });
  const text = await res.text();
  if (settings.taxMode === 'None') {
    expect(res.status(), text).toBe(201);
  } else {
    expect(res.status(), text).toBe(400);
    expect(text).toContain('Dishes outside GST (such as alcohol) cannot be on a GST bill with other dishes. Bill them on their own bill.');
  }
});
