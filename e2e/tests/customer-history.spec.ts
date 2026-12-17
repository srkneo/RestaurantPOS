import { test, expect } from '@playwright/test';
import { addCategory, addItem, ok, ownerApi, pageAs, uid } from './support/pos';

// CUST1b (billing gaps, spec 28): a loyalty guest's last order is repeated from the POS with one tap.

test('CUST1 reorder a guest\'s last order from the POS', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const mobile = `9${String(Date.now()).slice(-9)}`;
  const category = await addCategory(api, `CUST1 Food ${id}`);
  const dish = `CUST1 Khichdi ${id}`;
  const item = await addItem(api, { name: dish, price: 180, taxRate: 0, categoryId: category.id });

  await ok(await api.post('/api/customers', { data: { name: `CUST1 Guest ${id}`, phone: mobile, consent: true, details: { favourite: true } } }));
  const placed = await ok(await api.post('/api/orders', {
    data: { orderType: 'Takeaway', customerName: `CUST1 Guest ${id}`, customerPhone: mobile, clientOrderId: crypto.randomUUID(), items: [{ menuItemId: item.id, quantity: 2 }] },
  }));
  const bill = await ok(await api.post(`/api/orders/${placed.orderId}/bill`, { data: {} }));
  await ok(await api.post(`/api/bills/${bill.id}/payments`, { data: { method: 'Cash', amount: bill.total, version: bill.version } }));

  const page = await pageAs(browser);
  await page.goto('/pos');
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByLabel('Phone (optional)').fill(mobile);
  const card = page.getByTestId('guest-card');
  await expect(card.getByText(`CUST1 Guest ${id}`)).toBeVisible({ timeout: 5000 });
  await expect(card.getByLabel('Favourite guest')).toBeVisible();

  await card.getByRole('button', { name: `History of CUST1 Guest ${id}` }).click();
  await page.getByRole('button', { name: /^Reorder the order of/ }).first().click();
  await expect(page.getByRole('button', { name: `Type quantity of ${dish}, now 2` })).toBeVisible();
});
