// GROCUI8 (owner, 25 Dec 2026): the columns of the grocery bill moved with every arrow key, because the amount got wider or narrower.
import { test, expect, type Page } from '@playwright/test';
import { groceryShop, openCounter, qtyOf, rs, scan, staffOf, total } from './support/grocery';

const SALT = '8901000000019';
const BUTTER = '8901000000026';

// Left and right side of every heading that is on the screen, in whole pixels.
const columns = (page: Page) => page.locator('.retail-lines thead th').evaluateAll((cells) => cells
  .map((cell) => cell.getBoundingClientRect()).filter((box) => box.width > 0).map((box) => [Math.round(box.left), Math.round(box.right)]));
// Nothing stands outside of the table's box, and no figure is wider than its own cell.
const fits = (page: Page) => page.locator('.retail-lines-box').evaluate((box) => box.scrollWidth <= box.clientWidth + 1
  && [...box.querySelectorAll<HTMLElement>('tbody td')].every((cell) => cell.offsetWidth === 0 || cell.scrollWidth <= cell.clientWidth + 1));

async function till(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  const shop = await groceryShop('GROCUI8 Till');
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  return shop;
}

for (const [name, width, height] of [['a wide screen', 1920, 1000], ['a laptop', 1366, 768], ['a tablet', 1024, 768], ['a phone', 390, 844]] as const) {
  test(`GROCUI8 the columns stand still on ${name}`, async ({ page }) => {
    await till(page, width, height);
    await scan(page, SALT);
    await scan(page, BUTTER);
    const quantity = qtyOf(page, 'Butter 100 g');
    const before = await columns(page);
    expect(before.length).toBeGreaterThanOrEqual(4);
    for (const wanted of ['2', '3']) {
      await quantity.press('ArrowUp');
      await expect(quantity).toHaveValue(wanted);
      expect(await columns(page)).toEqual(before);
    }
    for (const many of ['10', '100', '999']) {
      await quantity.fill(many);
      await expect(quantity).toHaveValue(many);
      expect(await columns(page)).toEqual(before);
      expect(await fits(page)).toBe(true);
    }
    await quantity.fill('2');
    await quantity.press('ArrowDown');
    await expect(quantity).toHaveValue('1');
    expect(await columns(page)).toEqual(before);
    await expect(total(page)).toHaveText(rs(81));
    await expect(page.getByRole('button', { name: /^Remove/ }).first()).toBeInViewport({ ratio: 1 });
  });
}
