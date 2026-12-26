import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, addStaff, ownerApi, signIn, uid } from './support/pos';

// BILL2 (Mahesh, 13 Dec 2026): Shift+F9 places the order and prints only the bill (no KOT); in the bill window Shift+U
// records the whole amount by UPI in one key. A waiter does not get Bill only.
test('BILL2 Shift+F9 prints the bill with no KOT, then Shift+U in the bill window records the exact amount by UPI', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Bill2 Cat ${id}`);
  const dish = `Bill2 Tea ${id}`;
  await addItem(api, { name: dish, price: 30, categoryId: category.id, sortOrder: 1 });
  const cashier = await addStaff(api, 'cashier', `Bill2 Cashier ${id}`);

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  await signIn(page, cashier.email, cashier.password);
  await page.goto('/pos');
  const takeaway = page.getByRole('button', { name: 'Takeaway', exact: true });
  await expect(takeaway).toBeVisible();
  // The order type of the shop comes with the menu: F4 before that would switch away from it again.
  await expect(page.getByText(dish).first()).toBeVisible();
  if ((await takeaway.getAttribute('aria-pressed')) !== 'true') await page.keyboard.press('F4');
  await expect(takeaway).toHaveAttribute('aria-pressed', 'true');
  await addOnPos(page, dish);
  await page.getByLabel('Customer name').fill(`Bill2 Ravi ${id}`);
  await expect(page.getByRole('button', { name: 'Bill only (no KOT)', exact: true })).toBeVisible();

  const [billRes] = await Promise.all([
    page.waitForResponse((r) => /\/api\/orders\/\d+\/bill$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
    page.keyboard.press('Shift+F9'),
  ]);
  expect(billRes.ok(), await billRes.text()).toBe(true);
  const bill = await billRes.json();
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.join(' ')))
    .toBe(`/print/bill/${bill.id}?auto=1`);

  await page.keyboard.press('F10');
  const dialog = page.locator('[aria-labelledby="bill-title"]');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Record payment' })).toBeVisible();
  const [paid] = await Promise.all([
    page.waitForResponse((r) => /\/api\/bills\/\d+\/payments$/.test(r.url()) && r.request().method() === 'POST'),
    page.keyboard.press('Shift+U'),
  ]);
  expect(paid.status(), await paid.text()).toBe(200);
  const sent = paid.request().postDataJSON();
  expect(sent.method).toBe('Upi');
  expect(Number(sent.amount)).toBe(Number(bill.amountDue));
  await expect(dialog.getByText('Paid in full')).toBeVisible();
  await context.close();
});

test('BILL2 a waiter sees no Bill only button (negative)', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const waiter = await addStaff(api, 'waiter', `Bill2 Kiran ${id}`);
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, waiter.email, waiter.password);
  await page.goto('/pos');
  await expect(page.getByRole('button', { name: 'Place order', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Bill only (no KOT)', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Print bill only (no KOT)', exact: true })).toHaveCount(0);
  await context.close();
});
