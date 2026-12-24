import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, ok, ownerApi, signIn, uid } from './support/pos';

// DUE1 (Mahesh, 13 Dec 2026): a regular guest's bill goes on due from the bill window and is collected on the Dues page.
test('DUE1 bill put on due, then collected on the Dues page', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  await ok(await api.put('/api/dues/settings', { data: { dueEnabled: true, maxDuePerGuest: 100000 } }));
  const category = await addCategory(api, `Due Cat ${id}`);
  const thali = `Due Thali ${id}`;
  await addItem(api, { name: thali, price: 300, taxRate: 0, categoryId: category.id, sortOrder: 1 });
  const guest = `Due Guest ${id}`;
  const phone = `9${String(Date.now()).slice(-9)}`;

  await signIn(page);
  await page.goto('/pos?type=Takeaway');
  await addOnPos(page, thali);
  await page.getByLabel('Customer name').fill(guest);
  await page.getByRole('button', { name: 'Place order', exact: true }).click();
  await page.getByRole('button', { name: 'Bill & pay' }).click();
  await page.getByRole('button', { name: 'Make bill', exact: true }).click();

  await page.getByTestId('bill-due').click();
  await expect(page.getByRole('button', { name: 'Put on due' })).toBeDisabled();
  await page.getByLabel('Guest mobile number').fill(phone);
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await page.getByLabel('Guest name').fill(guest);
  await page.getByLabel('The guest agrees to be saved in the guest list').check();
  await page.getByRole('button', { name: 'Add guest' }).click();
  await expect(page.getByTestId('due-chosen')).toContainText(guest);
  const [onDue] = await Promise.all([
    page.waitForResponse((r) => /\/api\/bills\/\d+\/due$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Put on due' }).click(),
  ]);
  expect(onDue.status(), await onDue.text()).toBe(200);
  await expect(page.getByTestId('bill-on-due')).toBeVisible();

  // DUE2: the window is finished; there is no payment to record by mistake.
  await expect(page.getByTestId('bill-pay-later')).toContainText('On due: ₹300.00');
  await expect(page.getByRole('button', { name: 'Record payment' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'The guest pays now' })).toBeVisible();

  await page.goto('/dues');
  const row = page.getByRole('row', { name: new RegExp(guest) });
  await expect(row).toContainText('₹300.00');
  await row.getByRole('button', { name: 'Open' }).click();
  await page.getByLabel('Amount to collect').fill('100');
  await page.getByRole('button', { name: 'Collect', exact: true }).click();
  await expect(page.getByRole('row', { name: new RegExp(guest) })).toContainText('₹200.00');
  await page.getByRole('row', { name: new RegExp(guest) }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Collect', exact: true }).click();
  await expect(page.getByRole('row', { name: new RegExp(guest) })).toHaveCount(0);

  const dues = await ok(await api.get('/api/dues'));
  expect(dues.some((d: { name: string }) => d.name === guest)).toBe(false);
});
