import { test, expect } from '@playwright/test';
import { addCategory, addItem, signIn, ownerApi, uid } from './support/pos';

// UX4: Menu page keeps desktop rows to Edit + More and stacks items cleanly into cards on phones.
test('UX4 Menu page keeps actions under More and shows cards on phones without overflow', async ({ browser }) => {
  const id = uid();
  const api = await ownerApi();
  const category = await addCategory(api, `Ux4 ${id}`);
  const longName = `Ux4 ExtraLongTraditionalGujaratiThaliSpecial-${id}`;
  await addItem(api, { name: longName, price: 240, categoryId: category.id });

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(page);
  await page.goto('/admin/menu');
  await page.locator('#menu-search').fill(longName);

  const row = page.getByRole('row', { name: new RegExp(longName) });
  await expect(row.getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'More' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Delete' })).toBeHidden();

  await row.getByRole('button', { name: 'More' }).click();
  await expect(row.getByRole('button', { name: 'Sizes & extras' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Delete' })).toBeVisible();
  await row.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(row).toBeVisible();
  await page.close();

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await signIn(phone);
  await phone.goto('/admin/menu');
  await phone.locator('#menu-search').fill(longName);
  const phoneRow = phone.getByRole('row', { name: new RegExp(longName) });
  await expect(phoneRow).toBeVisible();
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await phoneRow.getByRole('button', { name: 'More' }).click();
  await expect(phoneRow.getByRole('button', { name: 'Recipe' })).toBeVisible();
  await phone.close();
});
