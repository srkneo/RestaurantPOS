import { test, expect } from '@playwright/test';
import { addStaff, ownerApi, signIn, uid } from './support/pos';

// ZR1: owner sees Day report (Z report) first under Reports; cashier has no Reports entry.
test('ZR1 owner opens Day report from Reports menu and cashier has no Reports entry', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const cashier = await addStaff(api, 'cashier', `ZrCashier ${id}`);

  const ownerPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(ownerPage);
  const mainNav = ownerPage.getByRole('navigation', { name: 'Main' });
  await mainNav.getByRole('button', { name: 'Reports', exact: true }).click();
  await mainNav.getByRole('link', { name: 'Day report (Z report)', exact: true }).click();
  await expect(ownerPage).toHaveURL(/\/reports\/day$/);
  await expect(ownerPage.getByRole('button', { name: 'Print Z report' })).toBeVisible();
  await ownerPage.close();

  const cashierPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(cashierPage, cashier.email, cashier.password);
  const cashierNav = cashierPage.getByRole('navigation', { name: 'Main' });
  await expect(cashierNav.getByRole('button', { name: 'Reports', exact: true })).toHaveCount(0);
  await expect(cashierNav.getByRole('link', { name: 'Day report (Z report)', exact: true })).toHaveCount(0);
  await cashierPage.close();
});
