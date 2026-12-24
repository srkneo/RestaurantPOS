// GROCUI2 (22 Dec 2026): the grocery counter as a till: it fills the screen and a bill is made with the keys only.
import { test, expect, type Page } from '@playwright/test';
import { groceryShop, openCounter, qtyOf, rs, scan, scanBox, staffOf, total } from './support/grocery';

const SALT = '8901000000019';
const BUTTER = '8901000000026';
const rows = (page: Page) => page.locator('[data-testid^="retail-line-"]');

async function till(page: Page) {
  await page.setViewportSize({ width: 1366, height: 768 });
  const shop = await groceryShop('GROCUI2 Till');
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  return shop;
}

test('GROCUI2 the till fills the screen: table, total and keys are all in view', async ({ page }) => {
  await till(page);
  await expect(page.getByRole('columnheader', { name: 'Code' })).toBeInViewport();
  await scan(page, SALT);
  await scan(page, BUTTER);
  await expect(rows(page)).toHaveCount(2);
  await expect(total(page)).toHaveText(rs(81));
  for (const name of ['Take payment', 'Quantity', 'Hold bill', 'Held bills (0)', 'Print last bill', 'Clear bill', 'Remove item']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await expect(total(page)).toBeInViewport({ ratio: 1 });
  // The table is on the left of the total and reaches down to the key bar.
  const lines = (await page.getByRole('region', { name: 'Items on this bill' }).boundingBox())!;
  const side = (await page.getByRole('complementary', { name: 'Bill total' }).boundingBox())!;
  const keys = (await page.getByRole('toolbar', { name: 'Counter keys' }).boundingBox())!;
  expect(side.x).toBeGreaterThanOrEqual(lines.x + lines.width - 1);
  expect(keys.y - (lines.y + lines.height)).toBeLessThan(30);
  expect(keys.y + keys.height).toBeLessThanOrEqual(768);
});

test('GROCUI2 a bill with the keys only, and keys that must do nothing (neg)', async ({ page }) => {
  await till(page);
  await page.keyboard.press('F2');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await scan(page, SALT);
  await expect(rows(page)).toHaveCount(1);
  await scan(page, BUTTER);
  await expect(rows(page)).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('F3');
  await expect(qtyOf(page, 'Salt 1 kg')).toBeFocused();
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await expect(scanBox(page)).toBeFocused();
  await expect(total(page)).toHaveText(rs(106));
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Delete');
  await expect(rows(page)).toHaveCount(1);
  await expect(total(page)).toHaveText(rs(50));
  await page.keyboard.press('F10');
  await expect(page.getByText('Press F10 again to clear the whole bill.')).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press('F2');
  const pay = page.getByRole('dialog', { name: 'Take ₹50.00' });
  await pay.getByLabel('Cash', { exact: true }).fill('100');
  await pay.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('region', { name: 'Last bill' })).toContainText('Give back ₹50.00');
  // GROCUI7: the paid bill has the right side until the next customer.
  for (const name of ['Print bill', 'Next customer']) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  // On paper the bill starts in the top left corner.
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.body.classList.add('retail-printing'));
  const paper = (await page.getByTestId('retail-receipt').boundingBox())!;
  expect([Math.round(paper.x), Math.round(paper.y)]).toEqual([0, 0]);
});
