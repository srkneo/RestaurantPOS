import { test, expect, type Locator } from '@playwright/test';
import { addCategory, addItem, ownerApi, signIn, uid } from './support/pos';

// FIX15b (Mahesh, 10 Dec): with a real menu the desktop dish grid scrolls inside a fixed-height column and rows were
// squeezed back to 132px, so photo tiles showed only the category. Fill the screen with photo tiles and check them.
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function fullyInside(tile: Locator, part: Locator) {
  const t = (await tile.boundingBox())!;
  const p = (await part.boundingBox())!;
  expect(p.height).toBeGreaterThan(10);
  expect(p.y).toBeGreaterThanOrEqual(t.y - 1);
  expect(p.y + p.height).toBeLessThanOrEqual(t.y + t.height + 1);
}

test('FIX15b: a long menu of photo dishes on a 1280x800 monitor shows every name and price inside its tile', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const cat = await addCategory(api, `ManyPhotos ${id}`);
  for (let i = 1; i <= 24; i++) {
    const item = await addItem(api, { name: `Photo dish ${i} ${id}`, price: 100 + i, categoryId: cat.id, taxRate: 0 });
    const res = await api.put(`/api/admin/menu/items/${item.id}/photo`, {
      multipart: { file: { name: 'dish.png', mimeType: 'image/png', buffer: SAMPLE_PNG } },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(page);
  await page.goto('/pos');
  await page.getByRole('button', { name: `ManyPhotos ${id}` }).click();
  const tiles = page.locator('.pos-items .pos-item').filter({ has: page.locator('img.pos-item-photo') });
  await expect(tiles).toHaveCount(24);
  for (const n of [0, 5, 23]) {
    const tile = tiles.nth(n);
    await tile.scrollIntoViewIfNeeded();
    await fullyInside(tile, tile.locator('.pos-item-name'));
    await fullyInside(tile, tile.locator('.pos-item-foot'));
  }
  await page.close();
});
