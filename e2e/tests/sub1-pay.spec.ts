import { test, expect, request } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, PLATFORM_EMAIL, PLATFORM_PASSWORD, addStaff, ok, pageAs, platformApi, signIn, uid } from './support/pos';

// SUB1: platform sets UPI details, owner pays by UPI claim on /admin/subscription, platform can reject a claim back to the old date.
function formatPaidDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

test('SUB1 owner taps I have paid, platform rejects claim, and cashier is blocked from Subscription', async ({ browser }) => {
  const id = uid();
  const bizName = `Sub1Cafe ${id}`;
  const ownerEmail = `sub1-${id}@e2e.local`;

  const anon = await request.newContext({ baseURL: BASE_URL });
  let oldPaidUntil = '';
  try {
    const res = await ok(await anon.post('/api/signup', {
      data: {
        restaurantName: bizName,
        ownerName: 'Kiran Patel',
        ownerEmail,
        ownerPhone: `9${String(Date.now()).slice(-9)}`,
        ownerPassword: OWNER_PASSWORD,
      },
    }));
    oldPaidUntil = formatPaidDate(res.trialUntil);
  } finally {
    await anon.dispose();
  }

  // Platform sets UPI ID via Support details page.
  const platformPage = await pageAs(browser, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await platformPage.goto('/platform/support');
  await platformPage.getByLabel('UPI ID').fill('vyom@okaxis');
  await platformPage.getByLabel('UPI payee name').fill('Vyom Solutions');
  await platformPage.getByLabel('Default grace days').fill('10');
  await platformPage.getByRole('button', { name: 'Save payment settings' }).click();
  await expect(platformPage.getByText('Payment settings saved.')).toBeVisible();

  // Owner opens Admin > Subscription, sees ₹500 and claims payment.
  const ownerPage = await pageAs(browser, ownerEmail, OWNER_PASSWORD);
  await ownerPage.getByRole('button', { name: 'Admin', exact: true }).click();
  await ownerPage.getByRole('link', { name: 'Subscription', exact: true }).click();
  await expect(ownerPage).toHaveURL(/\/admin\/subscription/);
  await expect(ownerPage.getByRole('heading', { name: 'Subscription and payment' })).toBeVisible();
  await expect(ownerPage.getByText(oldPaidUntil)).toBeVisible();
  await expect(ownerPage.getByRole('button', { name: 'I have paid ₹500' })).toBeVisible();

  await ownerPage.getByRole('button', { name: 'I have paid ₹500' }).click();
  const confirm = ownerPage.getByRole('dialog');
  await expect(confirm.getByText('Did you pay ₹500 to Vyom Solutions?')).toBeVisible();
  await confirm.getByRole('button', { name: 'Yes, I paid' }).click();
  await expect(ownerPage.getByText(/Thank you! Paid until/)).toBeVisible();
  await expect(ownerPage.getByText(/Your payment of ₹500/)).toBeVisible();
  await expect(ownerPage.getByRole('button', { name: 'I have paid ₹500' })).toBeDisabled();

  // Platform rejects the claim on /platform -> More -> Payment.
  await platformPage.goto('/platform');
  await platformPage.getByLabel('Search businesses').fill(bizName);
  const bizRow = platformPage.locator('tbody tr').filter({ hasText: bizName });
  await bizRow.getByRole('button', { name: 'More', exact: true }).click();
  await bizRow.getByRole('button', { name: 'Payment', exact: true }).click();
  const payDialog = platformPage.getByRole('dialog');
  await expect(payDialog.getByText('Claimed', { exact: true })).toBeVisible();
  await payDialog.getByRole('button', { name: 'Reject', exact: true }).click();
  const rejectConfirm = platformPage.getByRole('dialog');
  await rejectConfirm.getByRole('button', { name: 'Reject payment', exact: true }).click();
  await expect(platformPage.getByText(/Payment rejected\./)).toBeVisible();

  // Owner reloads and sees the old paid-until date again.
  await ownerPage.reload();
  await expect(ownerPage.getByText(oldPaidUntil)).toBeVisible();
  await expect(ownerPage.getByRole('button', { name: 'I have paid ₹500' })).toBeEnabled();

  // Negative: cashier has no Subscription entry and /admin/subscription shows no access.
  const ownerCtx = await request.newContext({ baseURL: BASE_URL });
  await ok(await ownerCtx.post('/api/auth/login', { data: { email: ownerEmail, password: OWNER_PASSWORD } }));
  const cashier = await addStaff(ownerCtx, 'cashier', `SubCashier ${id}`);
  await ownerCtx.dispose();

  const cashierPage = await pageAs(browser, cashier.email, cashier.password);
  await expect(cashierPage.getByRole('link', { name: 'Subscription' })).toHaveCount(0);
  await cashierPage.goto('/admin/subscription');
  await expect(cashierPage.getByText('You do not have access to this page.')).toBeVisible();

  await platformPage.close();
  await ownerPage.close();
  await cashierPage.close();
});
