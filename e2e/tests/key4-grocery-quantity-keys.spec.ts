import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, ok } from './support/pos';
import { groceryShop, openCounter, qtyOf, scan, scanBox, stockOf, total } from './support/grocery';

// KEY4 (23 Dec 2026): a grocery bill with the keyboard only: how many in the product list, more or less on the bill,
// one key for the whole payment, and the arrows in the held bills.
test('KEY4 the arrows change the quantity in the list and on the bill, and Shift+C or Shift+U pays and saves', async ({ page }) => {
  const shop = await groceryShop('E2E Key4', { products: ['salt', 'biscuits', 'sugar'], stock: true });
  await openCounter(page, shop.email, OWNER_PASSWORD);
  const before = await stockOf(shop.api, shop.p.salt);

  await scanBox(page).pressSequentially('salt', { delay: 40 });
  const count = page.getByTestId('retail-suggest-qty');
  await expect(count).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(count).toContainText('3');
  await expect(count).toContainText('₹75.00');
  await page.keyboard.press('Enter');
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('3');
  await expect(scanBox(page)).toBeFocused();

  // On the bill: one more, one less, and never below one.
  await page.keyboard.press('ArrowRight');
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('4');
  await page.keyboard.press('NumpadSubtract');
  await page.keyboard.press('ArrowLeft');
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('2');
  await expect(total(page)).toHaveText('₹50.00');

  // A loose product goes by 250 g.
  await scan(page, 'SUG1');
  await expect(qtyOf(page, 'Sugar loose')).toHaveValue('1');
  await page.keyboard.press('ArrowRight');
  await expect(qtyOf(page, 'Sugar loose')).toHaveValue('1.25');
  await expect(total(page)).toHaveText('₹105.00');

  await page.keyboard.press('F2');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Shift+U');
  await expect(page.getByTestId('retail-receipt')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const sales = await ok(await shop.api.get('/api/retail/reports/sales'));
  expect(Number(sales.upi ?? sales.totals?.upi)).toBe(105);
  expect(before - await stockOf(shop.api, shop.p.salt)).toBe(2);
});

test('KEY4 F8 and the arrows open a held bill; the last piece stays until Delete (negative)', async ({ page }) => {
  const shop = await groceryShop('E2E Key4b', { products: ['salt', 'biscuits'] });
  await openCounter(page, shop.email, OWNER_PASSWORD);
  for (const code of ['8901000000019', '8901000000033']) {
    await scan(page, code);
    await expect(page.locator('.retail-line-current')).toBeVisible();
    await page.keyboard.press('F4');
    await expect(page.getByText('Scan the first item to start the bill.')).toBeVisible();
  }
  await page.keyboard.press('F8');
  const rows = page.getByRole('dialog').getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).getByRole('button').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(1).getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.retail-line-current')).toBeVisible();

  await expect(scanBox(page)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('only one is left. Press Delete to take it off the bill.')).toBeVisible();
  await expect(page.locator('.retail-qty')).toHaveValue('1');
  await page.keyboard.press('Delete');
  await expect(page.getByText('Scan the first item to start the bill.')).toBeVisible();
});
