import { test, expect } from '@playwright/test';
import { addCategory, addItem, addStaff, ownerApi, signIn, uid } from './support/pos';

// KEY1b (Mahesh, 11 Dec): the bill window and the page keys work with the keyboard only (no mouse clicks).
// The short code is unique per run (the e2e database is shared), so no other spec can own it.
test('KEY1b keyboard only: F10 bill, Enter makes the bill, U and C pick the method, Enter records cash, Esc closes', async ({ browser }) => {
  const id = uid();
  const code = id.slice(-8).toUpperCase();
  const api = await ownerApi();
  const category = await addCategory(api, `KeysB ${id}`);
  const dish = `KeysB Tea ${id}`;
  await addItem(api, { name: dish, price: 20, categoryId: category.id, sortOrder: 1, shortCode: code });
  const cashier = await addStaff(api, 'cashier', `KeysB Cashier ${id}`);

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await signIn(page, cashier.email, cashier.password);
  await page.goto('/pos');
  const box = page.getByLabel('Short code', { exact: true });
  await expect(box).toBeVisible();
  const takeaway = page.getByRole('button', { name: 'Takeaway', exact: true });
  if ((await takeaway.getAttribute('aria-pressed')) !== 'true') await page.keyboard.press('F4');
  await expect(takeaway).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('F2');
  await expect(box).toBeFocused();
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
  await expect(page.locator('.pos-line', { hasText: dish })).toHaveCount(1);
  await page.getByLabel('Customer name').fill(`KeysB Ravi ${id}`);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.request().method() === 'POST'),
    page.keyboard.press('F8'),
  ]);
  expect(placed.ok(), await placed.text()).toBeTruthy();
  await expect(page.locator('.pos-line', { hasText: dish })).toHaveCount(0);

  await page.keyboard.press('F10');
  const bill = page.locator('[aria-labelledby="bill-title"]');
  await expect(bill).toBeVisible();
  await expect(bill.getByRole('button', { name: 'Make bill' })).toBeVisible();
  const [made] = await Promise.all([
    page.waitForResponse((r) => /\/api\/orders\/\d+\/bill$/.test(r.url()) && r.request().method() === 'POST'),
    page.keyboard.press('Enter'),
  ]);
  expect(made.status(), await made.text()).toBe(201);
  await expect(bill.getByRole('button', { name: 'Record payment' })).toBeVisible();

  await page.keyboard.press('u');
  await expect(bill.getByRole('button', { name: 'UPI', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('c');
  await expect(bill.getByRole('button', { name: 'Cash', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const [paid] = await Promise.all([
    page.waitForResponse((r) => /\/api\/bills\/\d+\/payments$/.test(r.url()) && r.request().method() === 'POST'),
    page.keyboard.press('Enter'),
  ]);
  expect(paid.status(), await paid.text()).toBe(200);
  await expect(bill.getByText('Paid in full')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(bill).toHaveCount(0);
  await context.close();
});

test('KEY1b Alt+O opens Orders and Alt+P the POS; a waiter gets nothing from Alt+O', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const waiter = await addStaff(api, 'waiter', `KeysB Waiter ${id}`);

  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  await signIn(owner);
  await owner.goto('/pos');
  await expect(owner.getByLabel('Search menu')).toBeVisible();
  await owner.keyboard.press('Alt+O');
  await expect(owner).toHaveURL(/\/orders$/);
  await expect(owner.getByRole('heading', { name: 'Orders', level: 1 })).toBeVisible();
  await owner.keyboard.press('Alt+P');
  await expect(owner).toHaveURL(/\/pos$/);
  await expect(owner.getByLabel('Search menu')).toBeVisible();
  await ownerContext.close();

  const waiterContext = await browser.newContext();
  const page = await waiterContext.newPage();
  await signIn(page, waiter.email, waiter.password);
  await page.goto('/pos');
  await expect(page.getByLabel('Search menu')).toBeVisible();
  await page.keyboard.press('Alt+O');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/pos$/);
  await waiterContext.close();
});
