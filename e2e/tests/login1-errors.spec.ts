import { test, expect } from '@playwright/test';
import { OWNER_EMAIL, OWNER_PASSWORD, STAFF_PASSWORD, addStaff, ownerApi, signIn, uid } from './support/pos';

test('LOGIN1: locked after 5 wrong tries, countdown shows, owner unlocks on Staff page, staff signs in', async ({ browser }) => {
  const api = await ownerApi();
  const staff = await addStaff(api, 'cashier', `LockUI ${uid()}`);

  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  await staffPage.goto('/login');
  await staffPage.getByLabel('Email').fill(staff.email);

  for (let i = 0; i < 4; i++) {
    await staffPage.getByLabel('Password').fill(`Wrong#${i}pass`);
    await staffPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(staffPage.getByRole('alert')).toContainText('Invalid email or password');
  }

  await staffPage.getByLabel('Password').fill('Wrong#5pass');
  await staffPage.getByRole('button', { name: 'Sign in' }).click();

  await expect(staffPage.getByRole('alert')).toContainText(/Too many wrong tries\. Try again in \d{2}:\d{2}/);
  await expect(staffPage.getByRole('button', { name: /Try again in \d{2}:\d{2}/ })).toBeDisabled();

  await staffPage.reload();
  await expect(staffPage.getByRole('alert')).toContainText(/Too many wrong tries\. Try again in \d{2}:\d{2}/);
  await expect(staffPage.getByRole('button', { name: /Try again in \d{2}:\d{2}/ })).toBeDisabled();
  await staffCtx.close();

  const ownerCtx = await browser.newContext();
  const ownerPage = await ownerCtx.newPage();
  await signIn(ownerPage, OWNER_EMAIL, OWNER_PASSWORD);
  await ownerPage.waitForURL((u) => !u.pathname.startsWith('/login'));
  await ownerPage.goto('/admin/staff');

  const row = ownerPage.getByRole('row').filter({ hasText: staff.email });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Unlock' }).click();
  await expect(ownerPage.getByText(/Sign-in unlocked/)).toBeVisible();
  await ownerCtx.close();

  const recoveredCtx = await browser.newContext();
  const recoveredPage = await recoveredCtx.newPage();
  await signIn(recoveredPage, staff.email, STAFF_PASSWORD);
  await expect(recoveredPage).toHaveURL(/\/pos$/);
  await recoveredCtx.close();
});
