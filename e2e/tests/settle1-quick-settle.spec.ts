import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, pageAs, uid } from './support/pos';

// SETTLE1 (billing gaps, spec 24): settle a printed table bill from the table view in cash, with change.

test('SETTLE1 settle a printed table bill in cash with change', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `SETTLE1 Food ${id}`);
  const dish = `SETTLE1 Thali ${id}`;
  await addItem(api, { name: dish, price: 180, taxRate: 0, categoryId: category.id });
  await ok(await api.post('/api/admin/tables', { data: { tableNumber: `S${id}`, isActive: true, sortOrder: 960, section: `Settle ${id}` } }));

  const page = await pageAs(browser);
  await page.goto('/tables');
  await page.getByRole('button', { name: `Open table S${id}`, exact: true }).click({ timeout: 5000 });
  await addOnPos(page, dish);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Place order' }).click(),
  ]);
  expect(placed.status()).toBe(200);
  const order = await placed.json();
  // The tile turns Paid only when the food was served and the bill is paid.
  for (const status of ['Ready', 'Served']) {
    const version = (await ok(await api.get(`/api/orders/${order.orderId}`))).version;
    await ok(await api.put(`/api/orders/${order.orderId}/status`, { data: { status, version } }));
  }
  const bill = await ok(await api.post(`/api/orders/${order.orderId}/bill`, { data: {} }));
  expect(Number(bill.amountDue)).toBeGreaterThan(0);

  await page.goto('/tables');
  const settle = page.getByRole('button', { name: `Settle table S${id}` });
  await settle.click({ timeout: 5000 });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('settle-due')).toContainText(`₹${Number(bill.amountDue).toFixed(2)}`);

  // Less cash than due: Settle stays off (negative).
  await dialog.getByLabel('Cash received').fill('100');
  await expect(dialog.getByRole('button', { name: 'Settle' })).toBeDisabled();

  const given = Math.ceil(Number(bill.amountDue) / 100) * 100 + 100;
  await dialog.getByLabel('Cash received').fill(String(given));
  await expect(dialog.getByTestId('settle-change')).toContainText(`₹${(given - Number(bill.amountDue)).toFixed(2)}`);
  await dialog.getByRole('button', { name: 'Settle' }).click();
  await expect(page.getByText(/Bill .+ is paid\./).last()).toBeVisible();

  const tile = page.getByRole('button', { name: `Open table S${id}`, exact: true });
  await expect(tile).toHaveClass(/pos-tile-paid/, { timeout: 5000 });
  await expect(page.getByRole('button', { name: `Settle table S${id}` })).toHaveCount(0);
  const saved = await ok(await api.get(`/api/orders/${order.orderId}/bill`));
  expect(saved.status).toBe('Paid');
  expect(saved.payments[0].method).toBe('Cash');
});
