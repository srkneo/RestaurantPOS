import { test, expect, type Page } from '@playwright/test';
import { addCategory, addItem, ownerApi, placeTakeaway, signIn, uid } from './support/pos';

// FIX9: an X (Close) in the top-right corner of the bill window, and the Tip section only with the tips feature.
// Switching tips off needs the platform (the E2E server has no platform account), so the off case answers the list in the browser.
const id = uid();
const itemName = `Fix9 Tea ${id}`;
const WITHOUT_TIPS = ['tables', 'kitchen-screen', 'tokens', 'reservations', 'qr-ordering', 'feedback', 'loyalty', 'stock', 'recipes', 'combos',
  'shifts', 'credit-notes', 'expenses'];

async function limitTo(page: Page, capabilities: string[]) {
  await page.route((url) => url.pathname === '/api/me/capabilities', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ capabilities }) }));
}

async function openBill(page: Page, customer: string) {
  await placeTakeaway(page, customer, [itemName]);
  await page.getByRole('button', { name: 'Bill & pay' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Make bill' }).click();
  await expect(dialog.getByRole('button', { name: 'Print bill' })).toBeVisible();
  return dialog;
}

test.beforeAll(async () => {
  const api = await ownerApi();
  const category = await addCategory(api, `Fix9 ${id}`);
  await addItem(api, { name: itemName, price: 30, categoryId: category.id });
});

test('FIX9 business without tips: no Tip section in the bill window, the X in the corner closes it', async ({ page }) => {
  await limitTo(page, WITHOUT_TIPS);
  await signIn(page);
  const dialog = await openBill(page, `Fix9 Asha ${id}`);
  await expect(dialog.getByRole('button', { name: 'Add tip' })).toHaveCount(0);
  await expect(dialog.getByLabel('Tip amount')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Close' })).toHaveCount(2);
  const x = dialog.getByRole('button', { name: 'Close' }).first();
  const box = await dialog.boundingBox();
  const xBox = await x.boundingBox();
  expect(xBox!.y - box!.y).toBeLessThan(60);
  expect(box!.x + box!.width - (xBox!.x + xBox!.width)).toBeLessThan(60);
  await x.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('FIX9 a business with tips still sees the Tip section, and the X closes the window', async ({ page }) => {
  await signIn(page);
  const res = await page.request.get('/api/me/capabilities');
  expect(res.status()).toBe(200);
  expect((await res.json()).capabilities).toContain('tips');
  const dialog = await openBill(page, `Fix9 Ravi ${id}`);
  await dialog.getByRole('button', { name: 'Add tip' }).click();
  await expect(dialog.getByLabel('Tip amount')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('FIX9 the X before Make bill closes the window and makes no bill', async ({ page }) => {
  await signIn(page);
  await placeTakeaway(page, `Fix9 Mira ${id}`, [itemName]);
  await page.getByRole('button', { name: 'Bill & pay' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Make bill' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Bill & pay' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Make bill' })).toBeVisible();
});
