import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, ok, signIn } from './support/pos';
import { newBusiness, putBilling } from './support/biz';

// ACT1 (24 Dec 2026): after a change in the settings the activity log lists what changed, in words, not the whole settings text.
test('ACT1 the activity log shows only the settings that changed', async ({ page }) => {
  const biz = await newBusiness('E2E Act1');
  await ok(await putBilling(biz.api, { upiId: 'first@upi', upiName: 'Act One', paperWidth: 80 }));
  await ok(await putBilling(biz.api, { upiId: 'second@upi', upiName: 'Act One', paperWidth: 58 }));

  await signIn(page, biz.email, OWNER_PASSWORD);
  await page.goto('/admin/activity');
  const row = page.getByRole('row').filter({ hasText: 'second@upi' }).first();
  await expect(row).toContainText('UPI ID: first@upi → second@upi');
  await expect(row).toContainText('Paper width: 80 → 58');
  await expect(row).not.toContainText('{');
  await expect(row).not.toContainText('Act One');

  // Who and what are readable, not one letter per line.
  const who = await row.locator('td').nth(1).evaluate((el) => el.clientWidth);
  expect(who).toBeGreaterThan(150);
  expect((await row.boundingBox())!.height).toBeLessThan(160);
});
