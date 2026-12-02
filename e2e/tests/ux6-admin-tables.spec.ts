import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, STAFF_PASSWORD, uid } from './support/pos';

// UX6: Staff, Tables and Activity log render phone cards below 768px with long emails/details wrapped cleanly.
test('UX6 admin tables fit on a 390px phone screen without horizontal overflow', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const tableNumber = `UX6-${id}`;
  const longEmail = `ux6.verylongstaffemailaddress_${id}@example.local`;

  await ok(await api.post('/api/admin/tables', { data: { tableNumber, sortOrder: 90, isActive: true } }));
  await ok(await api.post('/api/staff', {
    data: { displayName: `Ux6 Staff ${id}`, email: longEmail, password: STAFF_PASSWORD, role: 'cashier', isDevice: false },
  }));

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await signIn(phone);

  await phone.goto('/admin/staff');
  const staffRow = phone.getByRole('row', { name: new RegExp(`Ux6 Staff ${id}`) });
  await expect(staffRow).toBeVisible();
  await expect(staffRow.getByRole('button', { name: 'Edit' })).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await phone.goto('/admin/tables');
  const tableRow = phone.getByRole('row', { name: new RegExp(tableNumber) });
  await expect(tableRow).toBeVisible();
  await expect(tableRow.getByRole('button', { name: 'Edit' })).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await phone.goto('/admin/activity');
  await expect(phone.locator('table.pos-cards-table')).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await phone.close();
});
