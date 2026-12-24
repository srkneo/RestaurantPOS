import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, addStaff, ownerApi, signIn, uid } from './support/pos';

// SPLIT2 (Mahesh, 13 Dec 2026): a bill split three ways, paid in cash, UPI and cash; the bill is then Paid.
test('SPLIT2 split a bill 3 ways and pay each share', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Split2 Cat ${id}`);
  const dish = `Split2 Thali ${id}`;
  await addItem(api, { name: dish, price: 300, taxRate: 0, categoryId: category.id, sortOrder: 1 });
  const cashier = await addStaff(api, 'cashier', `Split2 Cashier ${id}`);

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  // No print windows in the test run.
  await page.addInitScript(() => { window.open = (() => null) as typeof window.open; });
  await signIn(page, cashier.email, cashier.password);
  await page.goto('/pos');
  const takeaway = page.getByRole('button', { name: 'Takeaway', exact: true });
  // FLAKY5: a click means Takeaway in any case; F4 goes to the next type, also when the page has just switched to Takeaway by itself.
  await takeaway.click();
  await expect(takeaway).toHaveAttribute('aria-pressed', 'true');
  await addOnPos(page, dish);
  await page.getByLabel('Customer name').fill(`Split2 Guest ${id}`);
  const [billRes] = await Promise.all([
    page.waitForResponse((r) => /\/api\/orders\/\d+\/bill$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
    page.keyboard.press('Shift+F9'),
  ]);
  expect(billRes.ok(), await billRes.text()).toBe(true);
  const bill = await billRes.json();

  await page.keyboard.press('F10');
  const dialog = page.locator('[aria-labelledby="bill-title"]');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('bill-split').click();
  await dialog.getByLabel('Number of people').fill('3');
  await dialog.getByTestId('split-show').click();
  await expect(dialog.getByTestId('split-share-3')).toBeVisible();

  const sent: number[] = [];
  for (const [n, kind] of [[1, 'cash'], [2, 'upi'], [3, 'cash']] as const) {
    const [paid] = await Promise.all([
      page.waitForResponse((r) => /\/api\/bills\/\d+\/payments$/.test(r.url()) && r.request().method() === 'POST'),
      dialog.getByTestId(`split-${kind}-${n}`).click(),
    ]);
    expect(paid.status(), await paid.text()).toBe(200);
    const body = paid.request().postDataJSON();
    expect(body.method).toBe(kind === 'cash' ? 'Cash' : 'Upi');
    sent.push(Number(body.amount));
    if (n < 3) await expect(dialog.getByTestId(`split-share-${n}`)).toContainText('Paid');
  }
  expect(sent.reduce((a, b) => a + b, 0)).toBeCloseTo(Number(bill.amountDue), 2);
  await expect(dialog.getByText('Paid in full')).toBeVisible();
  await context.close();
});
