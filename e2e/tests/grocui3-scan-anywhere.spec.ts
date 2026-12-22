// GROCUI3 (22 Dec 2026): a scan reaches the bill wherever the cursor is, and never becomes the cash amount.
import { test, expect, type Page } from '@playwright/test';
import { groceryShop, openCounter, qtyOf, rs, scan, staffOf, total } from './support/grocery';

const SALT = '8901000000019';
const BUTTER = '8901000000026';
const rows = (page: Page) => page.locator('[data-testid^="retail-line-"]');

async function till(page: Page) {
  const shop = await groceryShop('GROCUI3 Scan');
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  await scan(page, SALT);
  await expect(rows(page)).toHaveCount(1);
}

test('GROCUI3 a scan reaches the bill from the quantity box', async ({ page }) => {
  await till(page);
  await qtyOf(page, 'Salt 1 kg').focus();
  await page.keyboard.type(BUTTER);
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(2);
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('1');
  await expect(total(page)).toHaveText(rs(81));
});

test('GROCUI3 a scan in the cash box saves nothing (neg), and a note button pays', async ({ page }) => {
  await till(page);
  await page.keyboard.press('F2');
  const pay = page.getByRole('dialog', { name: 'Take ₹25.00' });
  await pay.getByLabel('Cash', { exact: true }).focus();
  await page.keyboard.type(BUTTER);
  await page.keyboard.press('Enter');
  await expect(pay.getByText('That scan was not added.')).toBeVisible();
  await expect(pay.getByLabel('Cash', { exact: true })).toHaveValue('');
  await pay.getByRole('button', { name: '₹50', exact: true }).click();
  await pay.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('region', { name: 'Last bill' })).toContainText('Give back ₹25.00');
});
