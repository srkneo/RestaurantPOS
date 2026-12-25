import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, addStaff, ownerApi, signIn, uid } from './support/pos';

// BILLUI5 (23 Dec 2026): on a small laptop the item lines of a bill were squeezed to a thin strip. They must be readable,
// also with the split panel open, and the whole window scrolls.
test('BILLUI5 the items of a bill can be read on a small laptop, also while splitting', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Billui5 Cat ${id}`);
  const dishes = [`Billui5 Tea ${id}`, `Billui5 Naan ${id}`, `Billui5 Dal ${id}`];
  for (const [i, name] of dishes.entries()) await addItem(api, { name, price: 50 + i, categoryId: category.id, sortOrder: i + 1 });
  const cashier = await addStaff(api, 'cashier', `Billui5 Cashier ${id}`);

  const context = await browser.newContext({ viewport: { width: 1280, height: 700 } });
  const page = await context.newPage();
  await page.addInitScript(() => { window.open = (() => null) as typeof window.open; });
  await signIn(page, cashier.email, cashier.password);
  await page.goto('/pos');
  const takeaway = page.getByRole('button', { name: 'Takeaway', exact: true });
  await expect(takeaway).toBeVisible();
  // The page is on the screen a moment before it listens to the keys.
  await expect(async () => {
    if ((await takeaway.getAttribute('aria-pressed')) !== 'true') await page.keyboard.press('F4');
    await expect(takeaway).toHaveAttribute('aria-pressed', 'true', { timeout: 500 });
  }).toPass();
  for (const dish of dishes) await addOnPos(page, dish);
  await page.getByLabel('Customer name').fill(`Billui5 Guest ${id}`);
  const [billRes] = await Promise.all([
    page.waitForResponse((r) => /\/api\/orders\/\d+\/bill$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
    page.keyboard.press('Shift+F9'),
  ]);
  expect(billRes.ok(), await billRes.text()).toBe(true);

  await page.keyboard.press('F10');
  const dialog = page.locator('[aria-labelledby="bill-title"]');
  await expect(dialog).toBeVisible();
  const items = dialog.getByTestId('bill-items-list');
  await expect(items).toContainText(dishes[2]);
  const inside = () => items.evaluate((el) => ({ shown: el.clientHeight, all: el.scrollHeight }));
  let box = await inside();
  expect(box.shown).toBeGreaterThanOrEqual(Math.min(box.all, 150));

  await dialog.getByTestId('bill-split').click();
  await dialog.getByLabel('Number of people').fill('3');
  await dialog.getByTestId('split-show').click();
  await expect(dialog.getByTestId('split-share-3')).toBeVisible();
  box = await inside();
  expect(box.shown).toBeGreaterThanOrEqual(Math.min(box.all, 150));

  // The window stays on the screen and scrolls.
  const win = await dialog.evaluate((el) => ({ bottom: el.getBoundingClientRect().bottom, view: window.innerHeight, scrolls: el.scrollHeight > el.clientHeight }));
  expect(win.bottom).toBeLessThanOrEqual(win.view);
  expect(win.scrolls).toBe(true);
  await context.close();
});
