import { test, expect, type Locator, type Page } from '@playwright/test';
import { signIn, OWNER_PASSWORD, ownerApi, addStaff } from './support/pos';
import { groceryShop, total } from './support/grocery';

// KEY3 (22 Dec 2026): the whole app without a mouse. Nothing in these tests clicks.
async function tabTo(page: Page, target: Locator, most = 40) {
  for (let i = 0; i < most; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}
async function goTo(page: Page, text: string) {
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: 'Go to a page' })).toBeVisible();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test('KEY3 a grocery owner adds a product, sells it and signs out with the keyboard only', async ({ page }) => {
  const shop = await groceryShop('Keys Kirana');
  await page.goto('/login');
  await tabTo(page, page.getByLabel('Email'));
  await page.keyboard.type(shop.email);
  await tabTo(page, page.getByLabel('Password', { exact: true }));
  await page.keyboard.type(OWNER_PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Products & stock' })).toBeVisible();

  await goTo(page, 'grocery products');
  await expect(page).toHaveURL(/\/retail\/products$/);
  await expect(page.getByRole('button', { name: 'Add product' })).toBeVisible();
  await page.keyboard.press('Alt+n');
  const dialog = page.getByRole('dialog', { name: 'Add product' });
  await expect(dialog).toBeVisible();
  await tabTo(page, dialog.getByLabel('Product name', { exact: true }));
  await page.keyboard.type('Keyboard Soap');
  await tabTo(page, dialog.getByLabel('HSN code', { exact: true }));
  await page.keyboard.type('3401');
  await tabTo(page, dialog.getByLabel('MRP (₹)', { exact: true }));
  await page.keyboard.type('40');
  await tabTo(page, dialog.getByLabel('Selling price (₹)', { exact: true }));
  await page.keyboard.type('38');
  await page.keyboard.press('Control+s');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row').filter({ hasText: 'Keyboard Soap' })).toBeVisible();

  // The list: from one Edit to the next with the arrow, Enter opens it, Escape comes back to the same button.
  await page.keyboard.press('/');
  await expect(page.locator('main input[type="search"]').first()).toBeFocused();
  const edits = page.locator('main tbody').getByRole('button', { name: /^Edit/ });
  await tabTo(page, edits.first(), 60);
  await page.keyboard.press('ArrowDown');
  await expect(edits.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(edits.nth(1)).toBeFocused();

  // The menu on top with the arrows.
  await page.keyboard.press('Alt+m');
  await expect(page.locator('.pos-nav :focus')).toHaveCount(1);

  await goTo(page, 'grocery billing');
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeFocused();
  await page.keyboard.type('keyboard', { delay: 50 });
  await expect(page.getByRole('option', { name: /Keyboard Soap/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(total(page)).toHaveText('₹38.00');
  await page.keyboard.press('F1');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toContainText('Ctrl+K');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F2');
  const pay = page.getByRole('dialog', { name: 'Take ₹38.00' });
  await tabTo(page, pay.getByLabel('Cash', { exact: true }));
  await page.keyboard.press('Control+a');
  await page.keyboard.type('38');
  await page.keyboard.press('Enter');
  await expect(pay).toBeHidden();
  await expect(page.getByText('Bill 1 paid: ₹38.00').first()).toBeVisible();

  await goTo(page, 'sign out');
  await expect(page).toHaveURL(/\/(login)?$/);
});

test('KEY3 a cashier finds only the pages of the menu, and typing is never taken as a key (neg)', async ({ page }) => {
  const api = await ownerApi();
  const cashier = await addStaff(api, 'cashier', 'Keys Cashier');
  await signIn(page, cashier.email, cashier.password);
  await expect(page).toHaveURL(/\/pos$/);
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Go to a page' });
  await expect(dialog).toBeVisible();
  await page.keyboard.type('staff');
  await expect(dialog.getByText('No page has this name.')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('orders');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/orders$/);
  const search = page.locator('main input[type="search"]').first();
  await expect(search).toBeVisible();
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await page.keyboard.type('a/?');
  await expect(search).toHaveValue('a/?');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
