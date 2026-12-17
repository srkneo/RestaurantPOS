import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, pageAs, uid } from './support/pos';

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
