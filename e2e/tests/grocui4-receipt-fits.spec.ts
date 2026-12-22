// GROCUI4 (22 Dec 2026): nothing on the printed grocery bill runs off the paper; the Amount column was cut off before.
import { test, expect, type Locator } from '@playwright/test';
import { addProduct, groceryShop, openCounter, scan, scanBox, staffOf } from './support/grocery';

// The cells and rows whose text or box goes over the right edge of the bill.
const outside = (receipt: Locator) => receipt.evaluate((bill) => {
  const edge = bill.getBoundingClientRect().right;
  return [...bill.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > edge + 0.5 || e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
    .map((e) => `${e.tagName} ${(e.textContent ?? '').trim().slice(0, 30)}`);
});

test('GROCUI4 a long name and large amounts stay on the paper, on 80 mm and 58 mm', async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await groceryShop('GROCUI4 Paper');
  await addProduct(shop.api, { name: 'Shree Ganesh Premium Basmati Rice Extra Long Grain 25 kg bag', shortCode: 'BAG25', mrp: 28999.5, sellingPrice: 27999.75, gstRate: 5, hsn: '10063020', unit: 'pack' });
  await addProduct(shop.api, { name: 'Supercalifragilisticexpialidociousagarbatti', shortCode: 'AGAR', mrp: 120, sellingPrice: 99, gstRate: 18, hsn: '3307', unit: 'piece' });
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  await scan(page, '8901000000019');
  await scan(page, '4*BAG25');
  await scan(page, '12*AGAR');
  await expect(page.locator('[data-testid^="retail-line-"]')).toHaveCount(3);
  await scanBox(page).press('F2');
  const pay = page.getByRole('dialog', { name: /^Take / });
  await pay.getByRole('button', { name: 'All cash' }).click();
  await pay.getByRole('button', { name: 'Save bill' }).click();
  const receipt = page.getByTestId('retail-receipt');
  await expect(receipt).toBeVisible();

  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.body.classList.add('retail-printing'));
  expect(await outside(receipt), '80 mm paper').toEqual([]);
  // The name has its own row; the four figures are next to each other under it, the amount at the right edge.
  const cells = receipt.getByRole('table').first().locator('tbody tr').nth(1).locator('td');
  const [name, qty, , , amount] = await Promise.all([0, 1, 2, 3, 4].map(async (n) => (await cells.nth(n).boundingBox())!));
  expect(qty.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
  expect(Math.abs(amount.y - qty.y)).toBeLessThan(1);
  expect(amount.x).toBeGreaterThan(qty.x);
  // Narrow paper: 48 mm is printed on a 58 mm roll.
  await receipt.evaluate((bill) => { bill.style.width = '48mm'; bill.style.fontSize = '10px'; });
  expect(await outside(receipt), '58 mm paper').toEqual([]);
  await page.screenshot({ path: 'test-results/receipt-58.png' });
});
