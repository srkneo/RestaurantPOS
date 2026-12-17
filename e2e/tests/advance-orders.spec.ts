import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, signIn, uid, uniquePhone } from './support/pos';

// ADV1 (Mahesh, 13 Dec 2026): a cake booked for tomorrow with an advance shows on the Orders page, Advance tab, under Tomorrow.
test('ADV1 book a cake for tomorrow with an advance', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  await ok(await api.put('/api/advance-orders/settings', { data: { advanceOrdersEnabled: true, advanceLeadMinutes: 60 } }));
  const category = await addCategory(api, `Adv Cat ${id}`);
  const cake = `Adv Cake ${id}`;
  await addItem(api, { name: cake, price: 800, taxRate: 0, categoryId: category.id, sortOrder: 1 });
  const guest = `Adv Guest ${id}`;
  const phone = uniquePhone();

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(18, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  const when = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T18:00`;

  await signIn(page);
  await page.goto('/pos?type=Takeaway');
  await addOnPos(page, cake);
  await page.getByLabel('Customer name').fill(guest);
  await page.locator('#pos-phone').fill(phone);
  await page.getByTestId('pos-advance').click();

  // A time in the past is refused before anything is sent.
  await page.getByLabel('Date and time').fill('2020-01-01T10:00');
  await page.getByRole('button', { name: 'Book advance order' }).click();
  await expect(page.getByText('Choose a time at least 30 minutes from now.')).toBeVisible();

  await page.getByLabel('Date and time').fill(when);
  await page.getByLabel('Advance (₹)').fill('300');
  const [booked] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/advance-orders' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Book advance order' }).click(),
  ]);
  expect(booked.status(), await booked.text()).toBe(201);
  const order = await booked.json();
  expect(order.advancePaid).toBe(300);
  expect(order.status).toBe('Booked');

  await page.goto('/orders?view=advance');
  const tomorrowSection = page.getByTestId('advance-group-tomorrow');
  const row = tomorrowSection.getByRole('row', { name: new RegExp(guest) });
  await expect(row).toContainText(cake);
  await expect(row).toContainText('₹800.00');
  await expect(row).toContainText('₹300.00');
  await expect(row).toContainText('Booked');
});
