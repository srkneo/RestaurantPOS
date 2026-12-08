import { test, expect, request as apiRequest } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, STAFF_PASSWORD, addCategory, addItem, addOnPos, ok, platformApi, signIn, uid } from './support/pos';

test('ANA1b: owner views sales analysis charts and totals; cashier has no access', async ({ browser }) => {
  const id = uid();
  const ownerEmail = `ana1-${id}@e2e.local`;
  const platform = await platformApi();
  try {
    await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: `Analysis Biz ${id}`,
        outletName: 'Main',
        ownerName: 'Ana Owner',
        ownerEmail,
        ownerPassword: OWNER_PASSWORD,
        outletType: 'takeaway-counter',
      },
    }));
  } finally {
    await platform.dispose();
  }

  const api = await apiRequest.newContext({ baseURL: BASE_URL });
  let cashierEmail = '';
  const dosaName = `AnaDosa ${id}`;
  const teaName = `AnaTea ${id}`;
  try {
    await ok(await api.post('/api/auth/login', { data: { email: ownerEmail, password: OWNER_PASSWORD } }));
    const cat = await addCategory(api, `AnaCat ${id}`);
    await addItem(api, { name: dosaName, price: 120, categoryId: cat.id, taxRate: 0 });
    await addItem(api, { name: teaName, price: 30, categoryId: cat.id, taxRate: 0 });
    cashierEmail = `ana-cashier-${id}@test.local`;
    await ok(await api.post('/api/staff', {
      data: { email: cashierEmail, displayName: `AnaCashier ${id}`, role: 'cashier', password: STAFF_PASSWORD, isDevice: false },
    }));
  } finally {
    await api.dispose();
  }

  const ownerPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(ownerPage, ownerEmail, OWNER_PASSWORD);

  // Place and pay two takeaway orders so bills exist for today's business day
  for (const [cust, item] of [[`GuestA ${id}`, dosaName], [`GuestB ${id}`, teaName]]) {
    await ownerPage.goto('/pos');
    await ownerPage.getByLabel('Customer name').fill(cust);
    await addOnPos(ownerPage, item);
    await ownerPage.getByRole('button', { name: 'Place order' }).click();
    const billDialog = ownerPage.getByRole('dialog');
    await expect(billDialog).toBeVisible();
    await billDialog.getByRole('button', { name: 'Make bill' }).click();
    await expect(billDialog.getByRole('heading', { name: /^Bill / })).toBeVisible();
    await billDialog.getByRole('button', { name: 'Exact' }).click();
    await billDialog.getByRole('button', { name: 'Record payment' }).click();
    await expect(billDialog.getByText('Paid in full')).toBeVisible();
    await billDialog.getByRole('button', { name: 'Close' }).last().click();
  }

  // Open Reports > Analysis
  const mainNav = ownerPage.getByRole('navigation', { name: 'Main' });
  await mainNav.getByRole('button', { name: 'Reports', exact: true }).click();
  await mainNav.getByRole('link', { name: 'Analysis', exact: true }).click();
  await expect(ownerPage).toHaveURL(/\/admin\/analysis$/);

  await expect(ownerPage.getByRole('heading', { name: 'Sales analysis' })).toBeVisible();
  await expect(ownerPage.getByRole('region', { name: 'Summary', exact: true })).toContainText('₹150.00');
  await expect(ownerPage.getByRole('region', { name: 'Top items', exact: true }).getByRole('cell', { name: dosaName })).toBeVisible();
  await expect(ownerPage.getByRole('region', { name: 'Sales over time', exact: true }).locator('svg').first()).toBeVisible();
  await ownerPage.close();

  // Negative: cashier sees no Analysis menu link; RequireRole shows the no-access text on the same URL (it does not redirect)
  const cashierPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(cashierPage, cashierEmail, STAFF_PASSWORD);
  await expect(cashierPage.getByRole('link', { name: 'Analysis', exact: true })).toHaveCount(0);
  await cashierPage.goto('/admin/analysis');
  await expect(cashierPage.getByText('You do not have access to this page.')).toBeVisible();
  await expect(cashierPage.getByRole('heading', { name: 'Sales analysis' })).toHaveCount(0);
  await cashierPage.close();
});
