import { test, expect } from '@playwright/test';
import { addCategory, addItem, addStaff, ownerApi, signIn, uid } from './support/pos';

// KEY1a (Mahesh, 11 Dec): the cashier takes an order with the keyboard only (no mouse clicks on the POS).
// The short code is unique per run (the e2e database is shared), so no other spec can own it.
test('KEY1a short code, + and - on the picked line, F8 places the order and F10 opens its bill, keyboard only', async ({ browser }) => {
  const id = uid();
  const code = id.slice(-8).toUpperCase();
  const api = await ownerApi();
  const category = await addCategory(api, `Keys ${id}`);
  const dish = `Keys Tea ${id}`;
  await addItem(api, { name: dish, price: 20, categoryId: category.id, sortOrder: 1, shortCode: code });
  const cashier = await addStaff(api, 'cashier', `Keys Cashier ${id}`);

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await signIn(page, cashier.email, cashier.password);
  await page.goto('/pos');
  const box = page.getByLabel('Short code', { exact: true });
  await expect(box).toBeVisible();

  // Takeaway: F4 switches the order type when the till starts on Dine-in.
  const takeaway = page.getByRole('button', { name: 'Takeaway', exact: true });
  if ((await takeaway.getAttribute('aria-pressed')) !== 'true') await page.keyboard.press('F4');
  await expect(takeaway).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('F2');
  await expect(box).toBeFocused();
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('');
  await page.keyboard.type(code.toLowerCase());
  await page.keyboard.press('Enter');
  const line = page.locator('.pos-line', { hasText: dish });
  await expect(line.locator('.pos-qty')).toHaveText('2');

  // Negative: + typed in the short code box is text, not a quantity.
  await page.keyboard.press('+');
  await expect(box).toHaveValue('+');
  await expect(line.locator('.pos-qty')).toHaveText('2');
  await page.keyboard.press('Backspace');

  await page.keyboard.press('Control+ArrowDown');
  await expect(page.locator('.pos-line-selected')).toContainText(dish);
  await page.keyboard.press('+');
  await expect(line.locator('.pos-qty')).toHaveText('3');
  await page.keyboard.press('-');
  await expect(line.locator('.pos-qty')).toHaveText('2');

  await page.getByLabel('Customer name').fill(`Keys Ravi ${id}`);
  const [placed] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.request().method() === 'POST'),
    page.keyboard.press('F8'),
  ]);
  expect(placed.ok(), await placed.text()).toBeTruthy();
  await expect(page.getByText(/Order placed\. Token \d+/).last()).toBeVisible();
  await expect(page.locator('.pos-line', { hasText: dish })).toHaveCount(0);

  await page.keyboard.press('F10');
  await expect(page.getByRole('dialog', { name: /^Bill/ })).toBeVisible();
  await context.close();
});

test('KEY1a F1 shows the keys; F6 with an unknown table number shows a message and picks no table', async ({ page }) => {
  await signIn(page);
  await page.goto('/pos');
  await expect(page.getByLabel('Search menu')).toBeVisible();

  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  // E2EFIX1 (19 Dec 2026): on a slow CI runner the first F1 can come before the POS key handler is ready; press again until the help window opens.
  await expect(async () => {
    if ((await help.count()) === 0) await page.keyboard.press('F1');
    await expect(help.getByText('Place order (KOT)')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000 });
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);

  const dineIn = page.getByRole('button', { name: 'Dine-in', exact: true });
  if ((await dineIn.getAttribute('aria-pressed')) !== 'true') await page.keyboard.press('F4');
  await expect(dineIn).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('F6');
  const tables = page.getByRole('dialog', { name: 'Tables' });
  await expect(tables.getByLabel('Table number')).toBeFocused();
  await page.keyboard.type('NO-SUCH-99');
  await page.keyboard.press('Enter');
  await expect(page.getByText('No table NO-SUCH-99')).toBeVisible();
  await expect(tables).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tables).toHaveCount(0);
  await expect(page.locator('#pos-table')).toHaveText('Choose table');
});
