import { test, expect } from '@playwright/test';
import { addCategory, addItem, ownerApi, signIn, uid } from './support/pos';

// IMG1g: drop a picture on the photo box saves it; dropping only a web address is refused and nothing is uploaded.
const SAMPLE_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('IMG1g drop a picture on the photo box; a dropped link is refused', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const cat = await addCategory(api, `DropCat ${id}`);
  const dish = `DropDish ${id}`;
  await addItem(api, { name: dish, price: 90, categoryId: cat.id, taxRate: 0 });

  await signIn(page);
  await page.goto('/admin/menu');
  await page.locator('#menu-search').fill(dish);
  await page.getByRole('row', { name: new RegExp(dish) }).getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Or paste a copied picture (Ctrl+V), or drop one here.')).toBeVisible();
  const box = dialog.locator('.pos-photo-box');

  // Negative: a dropped web address only.
  let uploads = 0;
  page.on('request', (r) => { if (r.method() === 'PUT' && /\/photo$/.test(r.url())) uploads += 1; });
  await box.evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData('text/uri-list', 'https://example.com/dish.jpg');
    dt.setData('text/html', '<img src="https://example.com/dish.jpg">');
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await expect(dialog.getByText('Copy the picture itself (right-click > Copy image) and paste it here, or save it first.')).toBeVisible();
  expect(uploads).toBe(0);

  // A real picture file.
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/photo$/.test(r.url()));
  await box.evaluate((el, b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'dish.png', { type: 'image/png' }));
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, SAMPLE_PNG_B64);
  expect((await saved).status()).toBe(200);
  await expect(dialog.locator('.pos-photo-preview img')).toBeVisible();
});
