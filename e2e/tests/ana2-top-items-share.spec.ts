
import { test, expect, request as apiRequest } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, addCategory, addItem, addOnPos, ok, platformApi, signIn, uid } from './support/pos';

// ANA2 (Mahesh, 10 Dec 2026): Other must not hide real data. 10 dishes priced 10..100 (no tax) sold once each:
// the chart shows the top 6 plus Other (4 items), Show as table lists all 10 rows and a total equal to the Sales tile.
test('ANA2: top items share lists every item, Other names its count and opens its items, total equals the Sales tile', async ({ browser }) => {
  const id = uid();
  const ownerEmail = `ana2-${id}@e2e.local`;
  const platform = await platformApi();
  try {
    await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: `Ana2 Biz ${id}`,
        outletName: 'Main',
        ownerName: 'Ana2 Owner',
        ownerEmail,
        ownerPassword: OWNER_PASSWORD,
        outletType: 'takeaway-counter',
      },
    }));
  } finally {
    await platform.dispose();
  }

  const names: string[] = [];
  const api = await apiRequest.newContext({ baseURL: BASE_URL });
  try {
    await ok(await api.post('/api/auth/login', { data: { email: ownerEmail, password: OWNER_PASSWORD } }));
    const cat = await addCategory(api, `Ana2Cat ${id}`);
    for (let n = 1; n <= 10; n++) {
      const name = `Ana2 Dish ${String(n).padStart(2, '0')} ${id}`;
      names.push(name);
      await addItem(api, { name, price: n * 10, categoryId: cat.id, taxRate: 0 });
    }
  } finally {
    await api.dispose();
  }

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(page, ownerEmail, OWNER_PASSWORD);

  // One paid takeaway bill with all 10 dishes (10 + 20 + ... + 100 = 550)
  await page.goto('/pos');
  await page.getByLabel('Customer name').fill(`Ana2Guest ${id}`);
  for (const name of names) {
    await addOnPos(page, name);
  }
  await page.getByRole('button', { name: 'Place order' }).click();
  const billDialog = page.getByRole('dialog');
  await expect(billDialog).toBeVisible();
  await billDialog.getByRole('button', { name: 'Make bill' }).click();
  await expect(billDialog.getByRole('heading', { name: /^Bill / })).toBeVisible();
  await billDialog.getByRole('button', { name: 'Exact' }).click();
  await billDialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(billDialog.getByText('Paid in full')).toBeVisible();
  await billDialog.getByRole('button', { name: 'Close' }).last().click();

  await page.goto('/admin/analysis');
  await expect(page.getByRole('heading', { name: 'Sales analysis' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Summary', exact: true })).toContainText('₹550.00');

  const card = page.getByRole('region', { name: 'Top items share', exact: true });
  // Other = dishes 01..04 = 10 + 20 + 30 + 40 = 100, qty 4, 18.2% of 550
  const otherButton = card.getByRole('button', { name: 'Other (4 items): ₹100.00, qty 4 (18.2%)' });
  await expect(otherButton).toBeVisible();
  await otherButton.click();
  const otherList = card.getByRole('table', { name: 'Items inside Other' });
  await expect(otherList).toBeVisible();
  await expect(otherList.getByRole('row')).toHaveCount(5);
  await expect(otherList.getByRole('cell', { name: names[0] })).toBeVisible();
  await expect(otherList.getByRole('cell', { name: names[9] })).toHaveCount(0);

  await card.getByRole('button', { name: 'Show as table' }).click();
  const table = card.getByRole('table');
  // header + 10 items + total row; no Other row in the table
  await expect(table.getByRole('row')).toHaveCount(12);
  await expect(table.getByRole('cell', { name: /^Other/ })).toHaveCount(0);
  for (const name of names) {
    await expect(table.getByRole('cell', { name, exact: true })).toBeVisible();
  }
  const totalRow = table.getByRole('row').last();
  await expect(totalRow).toContainText('Total');
  await expect(totalRow).toContainText('₹550.00');
  await expect(totalRow).toContainText('100.0%');
  await expect(card.getByText(/before bill discounts, tax and credit notes/)).toBeVisible();
  await page.close();
});
