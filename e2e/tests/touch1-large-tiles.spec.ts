import { test, expect } from '@playwright/test';
import { addCategory, addItem, ownerApi, signIn, uid } from './support/pos';

// TOUCH1 (Mahesh, 10 Dec): Settings > Touch size Large makes POS dish tiles bigger; Normal puts them back.
test('TOUCH1: Large touch size gives tall POS tiles, Normal returns to the usual size', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const cat = await addCategory(api, `Touch ${id}`);
  await addItem(api, { name: `Touch dish ${id}`, price: 120, categoryId: cat.id, taxRate: 0 });
  const current = await (await api.get('/api/admin/settings')).json();
  const put = async (touchSize: string) => {
    const res = await api.put('/api/admin/settings', { data: { ...current, touchSize } });
    expect(res.ok(), await res.text()).toBeTruthy();
  };
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await put('large');
    await signIn(page);
    await page.goto('/pos');
    await expect(page.locator('.pos-screen')).toHaveClass(/pos-touch-large/);
    await page.getByRole('button', { name: `Touch ${id}` }).click();
    const tile = page.locator('.pos-items .pos-item').filter({ hasText: `Touch dish ${id}` });
    await expect(tile).toHaveCount(1);
    expect((await tile.boundingBox())!.height).toBeGreaterThanOrEqual(165);

    const bad = await api.put('/api/admin/settings', { data: { ...current, touchSize: 'huge' } });
    expect(bad.status()).toBe(400);

    await put('normal');
    await page.reload();
    await expect(page.locator('.pos-screen')).not.toHaveClass(/pos-touch-large/);
  } finally {
    await put('normal');
    await page.close();
  }
});
