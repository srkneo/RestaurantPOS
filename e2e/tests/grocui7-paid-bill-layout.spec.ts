import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD } from './support/pos';
import { groceryShop, openCounter, scan, scanBox, total } from './support/grocery';

// GROCUI7 (24 Dec 2026, the owner's screenshots): keys for the amounts and for the paid bill, the mobile number box is not cut
// off on a laptop, and the parts of the till can be made bigger or smaller.
test('GROCUI7 a bill from payment to WhatsApp with the keys, and nothing of the paid bill is hidden', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 657 });
  await page.addInitScript(() => {
    (window as unknown as { __prints: number }).__prints = 0;
    window.print = () => { (window as unknown as { __prints: number }).__prints += 1; };
  });
  const shop = await groceryShop('E2E Grocui7', { products: ['salt', 'biscuits'], stock: true });
  await openCounter(page, shop.email, OWNER_PASSWORD);
  await scan(page, shop.p.salt.barcodes[0]);
  await expect(page.locator('.retail-line-current')).toHaveCount(1);
  await page.keyboard.press('F2');
  const cash = page.getByLabel('Cash', { exact: true });
  await expect(cash).toBeFocused();
  await page.keyboard.press('Shift+Digit3');
  await expect(cash).toHaveValue('100');
  await expect(page.getByTestId('retail-pay-check')).toContainText('Give back');
  await page.keyboard.press('Enter');

  const last = page.getByRole('region', { name: 'Last bill' });
  await expect(last).toBeVisible();
  // Everything the cashier needs is on the screen without scrolling.
  for (const part of [last.getByRole('button', { name: 'Print bill' }), last.getByRole('button', { name: 'Next customer' }), last.getByLabel('Customer mobile for the e-bill'), last.getByRole('button', { name: 'Send on WhatsApp' })]) {
    await expect(part).toBeInViewport({ ratio: 1 });
    const inside = await part.evaluate((el) => el.getBoundingClientRect().bottom <= el.closest('section')!.getBoundingClientRect().bottom);
    expect(inside).toBe(true);
  }
  await page.keyboard.press('F9');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __prints: number }).__prints)).toBe(1);
  await page.keyboard.press('Shift+F9');
  await expect(last.getByLabel('Customer mobile for the e-bill')).toBeFocused();
  await page.keyboard.type('9825012345');
  await expect(last.getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute('href', /919825012345/);

  // The next customer's first item makes the paid bill one line; Send bill opens it again.
  await page.keyboard.press('Escape');
  await expect(scanBox(page)).toBeFocused();
  await scan(page, shop.p.biscuits.barcodes[0]);
  await expect(total(page)).toBeInViewport();
  await expect(last.getByLabel('Customer mobile for the e-bill')).toBeHidden();
  await last.getByRole('button', { name: 'Send bill' }).click();
  await expect(last.getByLabel('Customer mobile for the e-bill')).toHaveValue('9825012345');
});

test('GROCUI7 the line beside the amount can be dragged, stays after a reload, and never hides the items (negative)', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const shop = await groceryShop('E2E Grocui7b', { products: ['salt'], stock: true });
  await openCounter(page, shop.email, OWNER_PASSWORD);
  await scan(page, shop.p.salt.barcodes[0]);
  const side = page.locator('.retail-side');
  const width = async () => Math.round((await side.boundingBox())!.width);
  const before = await width();
  const drag = async (by: number) => {
    const line = (await page.getByTestId('retail-splitter-side').boundingBox())!;
    await page.mouse.move(line.x + line.width / 2, line.y + line.height / 2);
    await page.mouse.down();
    await page.mouse.move(line.x + line.width / 2 + by, line.y + line.height / 2, { steps: 6 });
    await page.mouse.up();
  };
  await drag(-150);
  const wide = await width();
  expect(wide).toBeGreaterThan(before + 120);
  await page.reload();
  await expect(scanBox(page)).toBeVisible();
  await expect.poll(width).toBe(wide);

  await drag(-1200);
  await scan(page, shop.p.salt.barcodes[0]);
  await expect(page.locator('.retail-lines-box')).toBeInViewport();
  expect((await page.locator('.retail-lines-box').boundingBox())!.width).toBeGreaterThan(400);
  await page.getByTestId('retail-splitter-side').dblclick();
  await expect.poll(width).toBe(before);
});
