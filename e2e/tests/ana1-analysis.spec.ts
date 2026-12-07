import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, addStaff, ok, ownerApi, signIn, uid } from './support/pos';

test('ANA1b: owner views sales analysis charts and totals; cashier has no access', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const cat = await addCategory(api, `AnaCat ${id}`);
  const dosaName = `AnaDosa ${id}`;
  const teaName = `AnaTea ${id}`;
  await addItem(api, { name: dosaName, price: 120, categoryId: cat.id, taxRate: 0 });
  await addItem(api, { name: teaName, price: 30, categoryId: cat.id, taxRate: 0 });
  const cashier = await addStaff(api, 'cashier', `AnaCashier ${id}`);

  const ownerPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(ownerPage);

  // Place and pay two takeaway orders so bills exist for today's business day
  for (const [cust, item] of [[`GuestA ${id}`, dosaName], [`GuestB ${id}`, teaName]]) {
    await ownerPage.goto('/pos');
    await ownerPage.getByRole('button', { name: 'Takeaway', exact: true }).click();
    await ownerPage.getByLabel('Customer name').fill(cust);
    await addOnPos(ownerPage, item);
    await ownerPage.getByRole('button', { name: 'Place order' }).click();
    const openBill = ownerPage.getByRole('button', { name: 'Bill & pay' });
    if (await openBill.isVisible().catch(() => false)) {
      await openBill.click();
    }
    await ownerPage.getByRole('button', { name: 'Exact' }).click();
    await ownerPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(ownerPage.getByText(/Paid|Balance/i)).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Close' }).last().click();
  }

  // Open Reports > Analysis
  const mainNav = ownerPage.getByRole('navigation', { name: 'Main' });
  await mainNav.getByRole('button', { name: 'Reports', exact: true }).click();
  await mainNav.getByRole('link', { name: 'Analysis', exact: true }).click();
  await expect(ownerPage).toHaveURL(/\/admin\/analysis$/);

  await expect(ownerPage.getByRole('heading', { name: 'Sales analysis' })).toBeVisible();
  await expect(ownerPage.getByRole('region', { name: 'Top items' }).getByText(dosaName)).toBeVisible();
  await expect(ownerPage.locator('.recharts-wrapper svg').first()).toBeVisible();
  await ownerPage.close();

  // Negative: cashier sees no Analysis menu link and /admin/analysis redirects away
  const cashierPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(cashierPage, cashier.email, cashier.password);
  await expect(cashierPage.getByRole('link', { name: 'Analysis', exact: true })).toHaveCount(0);
  await cashierPage.goto('/admin/analysis');
  await expect(cashierPage).not.toHaveURL(/\/admin\/analysis$/);
  await cashierPage.close();
  await api.dispose();
});
