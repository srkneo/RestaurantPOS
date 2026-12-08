import { test, expect, type Locator } from '@playwright/test';
import { addCategory, addItem, ownerApi, signIn, uid } from './support/pos';

// IMG1f: dish tiles with photos keep the name and price inside the tile (not cut), on a laptop and a phone.
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function inside(tile: Locator, part: Locator) {
  const t = (await tile.boundingBox())!;
  const p = (await part.boundingBox())!;
  expect(p.height).toBeGreaterThan(0);
  expect(p.y).toBeGreaterThanOrEqual(t.y - 1);
  expect(p.y + p.height).toBeLessThanOrEqual(t.y + t.height + 1);
}

test('IMG1f tiles with and without a photo show name and price fully on desktop and phone', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const cat = await addCategory(api, `TileCat ${id}`);
  const plain = `TilePlain ${id}`;
  await addItem(api, { name: plain, price: 40, categoryId: cat.id, taxRate: 0 });
  const photo = `TilePhoto ${id} Special Gujarati Thali`;

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(page);
  await page.goto('/admin/menu');
  await page.getByRole('button', { name: 'Add item' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(photo);
  await dialog.getByLabel('Price (₹)').fill('150');
  await dialog.getByLabel('Upload photo').setInputFiles({ name: 'dish.png', mimeType: 'image/png', buffer: SAMPLE_PNG });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();

  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto('/pos');
    await page.getByLabel('Search menu').fill(id);
    const photoTile = page.getByRole('button', { name: `Add ${photo}`, exact: true });
    const plainTile = page.getByRole('button', { name: `Add ${plain}`, exact: true });
    await expect(photoTile.locator('img.pos-item-photo')).toBeVisible();
    await expect(plainTile.locator('img')).toHaveCount(0);
    for (const tile of [photoTile, plainTile]) {
      await expect(tile.locator('.pos-item-name')).toBeVisible();
      await inside(tile, tile.locator('.pos-item-name'));
      await inside(tile, tile.locator('.pos-item-foot'));
    }
  }

  // Negative: a dish without a photo shows no picture at all.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByLabel('Search menu').fill(plain);
  const only = page.getByRole('button', { name: `Add ${plain}`, exact: true });
  await expect(only.locator('.pos-item-name')).toBeVisible();
  await expect(only.locator('img.pos-item-photo')).toHaveCount(0);
  await page.close();
});
