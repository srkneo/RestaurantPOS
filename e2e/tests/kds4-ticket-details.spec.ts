import { test, expect } from '@playwright/test';
import { addCategory, addItem, addStaff, ok, ownerApi, pageAs, ticket, uid } from './support/pos';

// KDS4: the kitchen ticket shows the order type, the KOT number, a MM:SS timer and who placed the order.

test('KDS4 a waiter order shows type, KOT number, timer and the waiter name on the kitchen screen', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const name = `Kds4 Vada ${id}`;
  const category = await addCategory(api, `Kds4 Cat ${id}`);
  await addItem(api, { name, price: 40, categoryId: category.id });
  const menu = await ok(await api.get('/api/menuitems'));
  const dish = menu.find((m: { id: number; name: string }) => m.name === name);
  expect(dish, 'new dish on the menu').toBeTruthy();
  const waiter = await addStaff(api, 'waiter', `Kds4 Kiran ${id}`);

  const waiterPage = await pageAs(browser, waiter.email, waiter.password);
  const placed = await ok(await waiterPage.request.post('/api/orders', {
    data: { orderType: 'Takeaway', customerName: `Kds4LongGuestName${id}`, items: [{ menuItemId: dish.id, quantity: 1 }] },
  }));
  const token = String(placed.tokenNumber);

  const kitchen = await pageAs(browser);
  await kitchen.goto('/kitchen');
  await expect(kitchen.getByRole('heading', { name: 'Kitchen', exact: true })).toBeVisible({ timeout: 15_000 });
  const card = ticket(kitchen, token);
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card.getByText(`By Kds4 Kiran ${id}`)).toBeVisible();
  await expect(card.getByText(`KOT ${token}-1`, { exact: true })).toBeVisible();
  // GAP03b: with a long name the labels still stay inside the ticket.
  const box = (await card.boundingBox())!;
  const tags = (await card.locator('.kds-tags').boundingBox())!;
  expect(tags.x + tags.width).toBeLessThanOrEqual(box.x + box.width);
  await expect(card.getByText('Takeaway', { exact: true })).toBeVisible();
  await expect(card.getByText(/^(New|Late|Very late), \d\d+:\d\d$/)).toBeVisible();
  await expect(kitchen.getByText(/^Late: \d+\+ min$/)).toBeVisible();
});

test('KDS4 Late after outside 1-120 minutes is refused (negative)', async () => {
  const api = await ownerApi();
  const body = await ok(await api.get('/api/admin/settings'));
  const res = await api.put('/api/admin/settings', { data: { ...body, lateAfterMinutes: 121 } });
  const text = await res.text();
  expect(res.status(), text).toBe(400);
  expect(text).toContain('Late after 1 to 120 minutes.');
});
