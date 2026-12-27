import { expect, test } from '@playwright/test';
import { newBusiness } from './support/biz';
import { OWNER_PASSWORD, PLATFORM_EMAIL, PLATFORM_PASSWORD, pageAs } from './support/pos';

// FEED1 (25 Dec 2026): the owner writes a problem from the Admin menu, the platform owner sees it in the table and answers, and the
// answer stands on the owner's page.
test('FEED1 an owner sends a problem, the platform owner answers it; three letters are not enough', async ({ browser }) => {
  const biz = await newBusiness('E2E Feedback', { type: 'restaurant' });
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/orders');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('link', { name: 'Send feedback', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Send feedback' })).toBeVisible();
  await expect(page.getByText('Nothing sent yet.')).toBeVisible();

  const box = page.getByLabel('What went wrong?');
  await box.fill('bad');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Write a few words more, so that we understand it.')).toBeVisible();

  await box.fill('The bill print is too small\non 58 mm paper');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Thank you. We have it and will answer here.')).toBeVisible();
  const line = page.getByRole('listitem').filter({ hasText: 'The bill print is too small' });
  await expect(line).toContainText('Problem');
  await expect(line).toContainText('New');
  await expect(box).toHaveValue('');

  const platform = await pageAs(browser, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await platform.goto('/platform/feedback');
  await platform.getByLabel('Search text, business, name or mobile').fill(biz.name);
  const row = platform.getByRole('row').filter({ hasText: biz.name });
  await expect(row).toContainText('/account/feedback');
  await row.getByRole('button', { name: 'Open', exact: true }).click();
  const dialog = platform.getByRole('dialog');
  await expect(dialog).toContainText('on 58 mm paper');
  await dialog.getByLabel('State').selectOption('done');
  await dialog.getByLabel('Answer (the business reads it)').fill('Bigger letters come with the next version');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('Done');

  await page.reload();
  await expect(line).toContainText('Bigger letters come with the next version');
  await expect(line).toContainText('Done');
});

test('FEED1 a phone shows the page without sideways scrolling', async ({ browser }) => {
  const biz = await newBusiness('E2E Feedback Phone', { type: 'restaurant' });
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto('/account/feedback');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
