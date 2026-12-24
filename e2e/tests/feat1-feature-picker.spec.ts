import { test, expect } from '@playwright/test';
import { newBusiness } from './support/biz';
import { PLATFORM_EMAIL, PLATFORM_PASSWORD, ok, platformApi, signIn } from './support/pos';

// FEAT1 (24 Dec 2026): a grocery store has no restaurant features to tick, and a shop bills in one way at a time.
test('FEAT1 the features window shows only what fits the shop, one way of billing', async ({ page }) => {
  test.setTimeout(120_000);
  const kirana = await newBusiness('E2E Feat Kirana', { type: 'grocery' });
  const bakery = await newBusiness('E2E Feat Bakery', { type: 'bakery' });
  const platform = await platformApi();
  const saved = async (id: number): Promise<{ outletType: string; capabilities: string[] }> =>
    (await ok(await platform.get('/api/platform/tenants'))).find((t: { id: number }) => t.id === id);
  await signIn(page, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await page.goto('/platform');
  const open = async (name: string) => {
    await page.getByLabel('Search businesses').fill(name);
    await page.getByRole('row').filter({ hasText: name }).getByRole('button', { name: 'Features' }).click();
    return page.getByRole('dialog', { name: `Features of ${name}` });
  };

  let dialog = await open(kirana.name);
  await expect(dialog.getByRole('radio', { name: /^Grocery billing/ })).toBeChecked();
  await expect(dialog.getByRole('radio')).toHaveCount(1);
  for (const off of ['Tables', 'Kitchen screen', 'Tokens', 'Reservations', 'QR ordering', 'Recipes', 'Tips', 'Simple counter']) {
    await expect(dialog.getByRole('checkbox', { name: off, exact: true })).toHaveCount(0);
  }
  await dialog.getByRole('checkbox', { name: 'Expenses', exact: true }).uncheck();
  await dialog.getByRole('button', { name: 'Save features' }).click();
  await expect(dialog).toHaveCount(0);
  expect((await saved(kirana.id)).capabilities).toEqual(expect.arrayContaining(['retail', 'shifts', 'simple-counter']));
  expect((await saved(kirana.id)).capabilities).not.toContain('expenses');

  dialog = await open(bakery.name);
  await expect(dialog.getByRole('radio', { name: /^Quick counter/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Tables', exact: true })).toHaveCount(0);
  await dialog.getByRole('radio', { name: /^Orders and kitchen/ }).check();
  await dialog.getByRole('checkbox', { name: 'Tables', exact: true }).check();
  await dialog.getByRole('button', { name: 'Save features' }).click();
  await expect(dialog).toHaveCount(0);
  const after = await saved(bakery.id);
  expect(after.capabilities).toEqual(expect.arrayContaining(['tables', 'kitchen-screen', 'tokens', 'stock']));
  expect(after.capabilities).not.toContain('simple-counter');

  // The server refuses it too (neg).
  const wrong = await platform.put(`/api/platform/tenants/${kirana.id}/features`, { data: { outletType: 'grocery', capabilities: ['tables', 'retail'] } });
  expect(wrong.status()).toBe(400);
  expect(JSON.stringify(await wrong.json())).toContain('Tables does not go with Grocery store or supermarket.');
});
