import { test, expect } from '@playwright/test';
import { addCategory, addItem, ownerApi, signIn, uid } from './support/pos';

// CART2 (24 Dec 2026): the tile says how many are in the order, on a laptop and on a phone.
test('CART2 the number on the tile follows the taps and the order', async ({ page }) => {
  const api = await ownerApi();
  const cat = await addCategory(api, `Cart2 ${uid()}`);
  const name = `Cart2 Thali ${uid()}`;
  await addItem(api, { name, price: 200, categoryId: cat.id });
  await signIn(page);
  await page.goto('/pos');
  await page.getByLabel('Search menu').fill(name);
  const tile = page.getByRole('button', { name: `Add ${name}`, exact: true });
  const count = tile.getByTestId('pos-cart-count');
  await expect(count).toHaveCount(0);
  for (const n of ['1', '2', '3', '4']) {
    await tile.click();
    await expect(count).toHaveText(n);
  }
  await page.getByRole('button', { name: `One less ${name}`, exact: true }).click();
  await expect(count).toHaveText('3');

  // On a phone the number is inside the tile too.
  await page.setViewportSize({ width: 390, height: 844 });
  await tile.scrollIntoViewIfNeeded();
  const [outer, inner] = [(await tile.boundingBox())!, (await count.boundingBox())!];
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: `One less ${name}`, exact: true }).click();
  await expect(count).toHaveCount(0);
});
