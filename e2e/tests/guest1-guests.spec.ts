import { test, expect } from '@playwright/test';
import { newBusiness, putSettings } from './support/biz';
import { OWNER_PASSWORD, addCategory, addItem, addOnPos, ok, ownerApi, pageAs, uid } from './support/pos';

// GUEST1b (billing gaps, spec 26): a dine-in order for 4 guests shows Guests 4 on the bill and counts in the Guests report.

test('GUEST1 dine-in with 4 guests shows on the bill and in the report', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const settings = await ok(await api.get('/api/admin/settings'));
  await ok(await api.put('/api/admin/settings', { data: { ...settings, askGuests: 'required' } }));
  try {
    const category = await addCategory(api, `GUEST1 Food ${id}`);
    const dish = `GUEST1 Thali ${id}`;
    await addItem(api, { name: dish, price: 200, taxRate: 0, categoryId: category.id });
    await ok(await api.post('/api/admin/tables', { data: { tableNumber: `Q${id}`, isActive: true, sortOrder: 970, section: `Guests ${id}` } }));

    const page = await pageAs(browser);
    await page.goto('/tables');
    await page.getByRole('button', { name: `Open table Q${id}`, exact: true }).click({ timeout: 5000 });
    await addOnPos(page, dish);

    // Needed and not chosen: Place order is refused (negative).
    await page.getByRole('button', { name: 'Place order' }).click();
    await expect(page.getByText('Enter the number of guests.').last()).toBeVisible();

    await page.getByRole('button', { name: '4 guests' }).click();
    const [placed] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Place order' }).click(),
    ]);
    expect(placed.status()).toBe(200);
    const { orderId } = await placed.json();

    const bill = await ok(await api.post(`/api/orders/${orderId}/bill`, { data: {} }));
    expect(bill.guests).toBe(4);

    const report = await ok(await api.get(`/api/reports/guests?from=${bill.businessDate}&to=${bill.businessDate}`));
    expect(report.guests).toBeGreaterThanOrEqual(4);

    await page.goto('/admin/reports');
    await expect(page.getByRole('region', { name: 'Guests', exact: true }).getByText('Average per guest').first()).toBeVisible({ timeout: 5000 });
  } finally {
    await ok(await api.put('/api/admin/settings', { data: { ...settings, askGuests: settings.askGuests ?? 'off' } }));
  }
});

// GUESTUI2 (owner, 28 Dec 2026, 32 inch and 27 inch monitors): the guest buttons stood in two rows under the table.
test('GUESTUI2 table, guests and search stand in one row on every screen, and fit on a phone', async ({ browser }) => {
  const shop = await newBusiness('E2E Guests Row', { type: 'restaurant' });
  await putSettings(shop.api, { askGuests: 'optional' });
  const page = await pageAs(browser, shop.email, OWNER_PASSWORD);
  for (const [width, height] of [[1280, 720], [1366, 768], [1536, 740], [1920, 1080], [2560, 1440]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/pos');
    await expect(page.getByRole('button', { name: '4 guests' })).toBeVisible();
    const boxes = await Promise.all([page.locator('#pos-table'), page.getByRole('button', { name: '1 guests' }), page.getByRole('button', { name: '6 guests' }), page.locator('#pos-guests'), page.locator('#pos-search')].map(async (l) => (await l.boundingBox())!));
    for (const box of boxes) {
      expect(Math.abs(box.y - boxes[0].y), `${width}`).toBeLessThanOrEqual(2);
      expect(Math.abs(box.height - boxes[0].height), `${width}`).toBeLessThanOrEqual(2);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/pos');
  const first = (await page.getByRole('button', { name: '1 guests' }).boundingBox())!;
  const box = (await page.locator('#pos-guests').boundingBox())!;
  expect(Math.abs(box.y - first.y)).toBeLessThanOrEqual(2);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.context().close();
});
