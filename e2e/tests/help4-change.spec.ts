import { expect, test } from '@playwright/test';
import { category, dish, newBusiness, order } from './support/biz';
import { OWNER_PASSWORD, STAFF_PASSWORD, addStaff, pageAs } from './support/pos';

// HELP4 (24 Dec 2026): a change from the Help box: the card first, Enter alone does nothing, Yes does it, Undo takes it back.
test('HELP4 cancel an order from Help and undo it, change a price, and what is never offered', async ({ browser }) => {
  test.setTimeout(120_000);
  const biz = await newBusiness('E2E Help Change', { type: 'restaurant' });
  const cat = await category(biz.api, 'Mains');
  const tikka = await dish(biz.api, cat.id, 'Paneer Tikka', 180, { taxRate: 0 });
  const placed = await order(biz.api, [{ menuItemId: tikka.id, quantity: 2 }]);
  const waiter = await addStaff(biz.api, 'waiter', 'Ravi');
  const status = async () => (await (await biz.api.get(`/api/orders/${placed.orderId}`)).json()).status;

  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/orders');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Alt+h');
  const box = page.getByRole('combobox', { name: 'Ask a question about the software' });
  await expect(page.getByRole('option').first()).toBeVisible();
  const card = async (wish: string) => { await box.fill(''); await box.fill(wish); await box.press('Enter'); await expect(page.getByText('Nothing is changed yet. Is this right?')).toBeVisible(); };

  // Enter on the card is "No".
  await card(`cancel order ${placed.tokenNumber}`);
  await expect(page.getByRole('button', { name: 'No', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Nothing is changed yet. Is this right?')).toBeHidden();
  expect(await status()).toBe('Received');

  await card(`cancel order ${placed.tokenNumber}`);
  await page.getByRole('radio', { name: 'Customer left' }).check();
  await page.getByRole('button', { name: 'Yes, do it' }).click();
  await expect(page.getByText('Done', { exact: true })).toBeVisible();
  expect(await status()).toBe('Cancelled');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, do it' }).click();
  await expect(page.getByText('Undone. It is as before.')).toBeVisible();
  expect(await status()).toBe('Received');

  await card('change the price of paneer tikka to 220');
  await expect(page.getByText('₹180.00')).toBeVisible();
  await page.getByRole('button', { name: 'Yes, do it' }).click();
  await expect(page.getByText('Done', { exact: true })).toBeVisible();

  // A bill paid in cash was UPI (PAYFIX1): the owner needs no PIN, and Undo makes it cash again.
  const bill = await (await biz.api.post(`/api/orders/${placed.orderId}/bill`, { data: {} })).json();
  expect((await biz.api.post(`/api/bills/${bill.id}/payments`, { data: { method: 'cash', amount: bill.total, tendered: bill.total, version: bill.version } })).ok()).toBeTruthy();
  const paidBy = async () => (await (await biz.api.get(`/api/bills/${bill.id}`)).json()).payments[0].method;
  await card(`bill ${bill.invoiceNumber.match(/\d+$/)[0]} was UPI not cash`);
  await page.getByRole('button', { name: 'Yes, do it' }).click();
  await expect(page.getByText('Done', { exact: true })).toBeVisible();
  expect((await paidBy()).toLowerCase()).toBe('upi');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, do it' }).click();
  await expect(page.getByText('Undone. It is as before.')).toBeVisible();
  expect((await paidBy()).toLowerCase()).toBe('cash');

  // The list has the three changes and the two undos.
  await box.fill('undo');
  await box.press('Enter');
  await expect(page.getByRole('heading', { name: 'Changes made here' })).toBeVisible();
  await expect(page.locator('.help-changes li')).toHaveCount(5);

  // Neg: never many at once, never a bill.
  for (const wish of ['cancel all orders', 'delete bill 12']) {
    await box.fill(wish);
    await expect(page.getByRole('option', { name: /^Cancel an order/ })).toHaveCount(0);
  }
  await page.context().close();
  const other = await pageAs(browser, waiter.email, STAFF_PASSWORD);
  const refused = await other.request.post('/api/help/change/card', { data: { kind: 'price', name: 'paneer', value: 1 } });
  expect((await refused.json()).state).toBe('notYours');
  await other.context().close();
});
