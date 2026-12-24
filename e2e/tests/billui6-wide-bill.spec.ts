import { test, expect, type Page } from '@playwright/test';
import { addCategory, addItem, ownerApi, placeTakeaway, signIn, uid } from './support/pos';

// BILLUI6 (24 Dec 2026): on a PC and a tablet the bill is left and the payment right; on a phone one column, payment before the extras.
const box = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;

test('BILLUI6 a bill with ten dishes fits a laptop, a tablet and a phone', async ({ page }) => {
  test.setTimeout(120_000);
  const api = await ownerApi();
  const cat = await addCategory(api, `Bill6 ${uid()}`);
  const names = Array.from({ length: 10 }, (_, i) => `Bill6 ${uid()} ${i + 1}`);
  for (const name of names) await addItem(api, { name, price: 100, categoryId: cat.id });
  await page.setViewportSize({ width: 1366, height: 657 });
  await signIn(page);
  await placeTakeaway(page, `Bill6 ${uid()}`, names);
  await page.getByRole('button', { name: /^Bill & pay/ }).first().click();
  await page.getByRole('button', { name: 'Make bill' }).click();
  await expect(page.getByTestId('bill-pay')).toBeVisible();

  for (const [width, height] of [[1366, 657], [1920, 1000], [820, 1180]]) {
    await page.setViewportSize({ width, height });
    const [items, total, pay] = [await box(page, 'bill-items-list'), await box(page, 'bill-total-line'), await box(page, 'bill-pay')];
    expect(pay.x, `${width}: the payment is right of the items`).toBeGreaterThan(items.x + items.width);
    expect(items.height, `${width}: at least five lines are readable`).toBeGreaterThan(130);
    expect(pay.y + pay.height, `${width}: the payment is on the screen`).toBeLessThanOrEqual(height);
    expect(total.y + total.height).toBeLessThanOrEqual(height);
    await expect(page.getByRole('button', { name: 'Record payment' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Print bill' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('bill-all-items')).toBeHidden();
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('bill-items-list').getByText(names[9])).toBeHidden();
  const [pay, extras] = [await box(page, 'bill-pay'), await box(page, 'bill-extras')];
  expect(extras.y, 'phone: the payment comes before the extra actions').toBeGreaterThan(pay.y + pay.height - 1);
  await page.getByRole('button', { name: 'Show all 10 items' }).click();
  await expect(page.getByTestId('bill-items-list').getByText(names[9])).toBeVisible();
  expect(await page.locator('.pos-bill-dialog').evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
});
