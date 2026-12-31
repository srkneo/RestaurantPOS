import { expect, test } from '@playwright/test';
import { category, dish, makeBill, newBusiness, order, payBill } from './support/biz';
import { OWNER_PASSWORD, STAFF_PASSWORD, addStaff, ok, pageAs } from './support/pos';

// HELP3 (24 Dec 2026): the Help box looks up an order, a bill and a price in the shop's own data, asks which one, and changes nothing.
test('HELP3 why was the order not taken, is the bill paid, which one do you mean', async ({ browser }) => {
  test.setTimeout(120_000);
  const biz = await newBusiness('E2E Help Look', { type: 'restaurant' });
  const cat = await category(biz.api, 'Mains');
  const tikka = await dish(biz.api, cat.id, 'Paneer Tikka', 180, { taxRate: 0 });
  await dish(biz.api, cat.id, 'Paneer Roll', 120, { taxRate: 0 });
  const line = [{ menuItemId: tikka.id, quantity: 2 }];
  const gone = await order(biz.api, line);
  await ok(await biz.api.post(`/api/orders/${gone.orderId}/cancel`, { data: { reason: 'Guest left', version: 1 } }));
  const kept = await order(biz.api, line);
  const bill = await makeBill(biz.api, kept.orderId, { discountPercent: 5 });
  const waiter = await addStaff(biz.api, 'waiter', 'Ravi');

  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/orders');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Alt+h');
  const box = page.getByRole('combobox', { name: 'Ask a question about the software' });
  await expect(page.getByRole('option').first()).toBeVisible();
  const ask = async (question: string) => { await box.fill(''); await box.fill(question); await expect(page.getByRole('option', { name: /^Look up: / })).toBeVisible(); await box.press('Enter'); };

  await ask(`why was order ${gone.tokenNumber} not taken`);
  await expect(page.getByText(/^Cancelled at .*Reason: Guest left$/)).toBeVisible();
  const number = Number(bill.invoiceNumber.split('/').pop());
  await ask(`is bill ${number} paid`);
  await expect(page.getByText(/^Not paid yet: ₹/)).toBeVisible();
  await payBill(biz.api, bill, 'Upi');
  await ask(`is bill ${number} paid`);
  await expect(page.getByText(/^Paid: ₹/)).toBeVisible();

  // More than one fits: a list, nothing is chosen.
  await ask('price of paneer');
  await page.getByRole('group', { name: 'Which one do you mean?' }).getByRole('button', { name: /Paneer Roll/ }).click();
  await expect(page.getByText('Price: ₹120.00')).toBeVisible();

  // Neg: no such order, and a role that sees no bills.
  await ask('order 999');
  await expect(page.getByText(/There is no order with this number/)).toBeVisible();
  await page.context().close();
  const other = await pageAs(browser, waiter.email, STAFF_PASSWORD);
  expect((await (await other.request.get(`/api/help/look/bill?number=${number}`)).json()).state).toBe('notYours');
  await other.context().close();
});
