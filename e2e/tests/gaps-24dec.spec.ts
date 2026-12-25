import { test, expect } from '@playwright/test';
import { addStaff, pageAs, STAFF_PASSWORD } from './support/pos';
import { category, dish, makeBill, newBusiness, order, payBill } from './support/biz';

// Owner, 24 Dec 2026: the gaps that the question study found (PAYFIX1, FIND1, EXPFIX1, KBACK1, PASS1).

test('GAP-1 an old bill is found by the mobile number and its Cash becomes UPI', async ({ browser }) => {
  const biz = await newBusiness('Gap Cafe');
  const thali = await dish(biz.api, (await category(biz.api, 'Meals')).id, 'Thali', 120);
  const placed = await order(biz.api, [{ menuItemId: thali.id, quantity: 1 }], { customerName: 'Ramesh', customerPhone: '9825011223' });
  const bill = await makeBill(biz.api, placed.orderId);
  await payBill(biz.api, bill);

  const page = await pageAs(browser, biz.email);
  await page.goto('/orders');
  await page.getByRole('button', { name: 'Find an old bill' }).click();
  const dialog = page.getByRole('dialog', { name: 'Find an old bill' });
  await dialog.getByLabel('Bill number or mobile number').fill('0000');
  await dialog.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('No bill found.');
  await dialog.getByLabel('Bill number or mobile number').fill('1223');
  await dialog.getByRole('button', { name: 'Find', exact: true }).click();
  await dialog.getByRole('button', { name: `Open bill ${bill.invoiceNumber}` }).click();

  await page.getByRole('button', { name: 'Change to UPI' }).click();
  const ask = page.getByRole('dialog', { name: 'Change to UPI' });
  await expect(ask).toContainText('was taken as Cash. Change it to UPI?');
  await ask.getByRole('button', { name: 'Change to UPI' }).click();
  await expect(page.getByText('Payment changed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change to Cash' })).toBeVisible();
});

test('GAP-2 a wrong expense is corrected and both lines stay', async ({ browser }) => {
  const biz = await newBusiness('Gap Expense');
  const page = await pageAs(browser, biz.email);
  await page.goto('/expenses');
  await page.getByLabel('Paid from').selectOption('Other');
  await page.getByLabel('Amount').fill('1200');
  await page.getByRole('button', { name: 'Save expense' }).click();
  await page.getByRole('button', { name: /^Correct .*1200/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Correct an expense' });
  await dialog.getByLabel('Amount').fill('120');
  await dialog.getByLabel('Why is it corrected?').fill('One zero too many');
  await dialog.getByRole('button', { name: 'Save correction' }).click();
  await expect(page.getByText('Total ₹120.00')).toBeVisible();
  await expect(page.getByText('Correction: One zero too many')).toBeVisible();
});

test('GAP-3 a ticket marked ready by mistake comes back on the kitchen screen', async ({ browser }) => {
  const biz = await newBusiness('Gap Kitchen');
  const thali = await dish(biz.api, (await category(biz.api, 'Meals')).id, 'Thali', 120);
  await order(biz.api, [{ menuItemId: thali.id, quantity: 1 }], { customerName: 'Asha' });
  const page = await pageAs(browser, biz.email);
  await page.goto('/kitchen');
  await page.getByRole('button', { name: 'Start cooking' }).click();
  await page.getByRole('button', { name: 'Mark ready' }).click();
  await page.getByRole('region', { name: 'Ready tokens' }).getByRole('button', { name: 'Not ready yet' }).click();
  await expect(page.getByRole('button', { name: 'Mark ready' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ready tokens' })).toHaveCount(0);
});

test('GAP-4 a waiter changes the own password and signs in with it', async ({ browser }) => {
  const biz = await newBusiness('Gap Staff');
  const waiter = await addStaff(biz.api, 'waiter', 'Kiran');
  const page = await pageAs(browser, waiter.email, STAFF_PASSWORD);
  await page.getByRole('link', { name: 'Change password' }).click();
  await page.getByLabel('Current password').fill('Wrong#1234');
  await page.getByLabel('New password', { exact: true }).fill('Newer#1234');
  await page.getByLabel('Type the new password again').fill('Newer#1234');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('The current password is not right.')).toBeVisible();
  await page.getByLabel('Current password').fill(STAFF_PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed. Other devices are signed out.')).toBeVisible();
  await pageAs(browser, waiter.email, 'Newer#1234');
});
