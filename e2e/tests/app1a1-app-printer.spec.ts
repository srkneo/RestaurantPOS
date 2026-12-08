import { test, expect } from '@playwright/test';
import { pageAs } from './support/pos';

// APP1a1 negative: in a normal browser there is no window.AioPrinter, so "This app's printer" is never offered.
test('APP1a1 negative: a normal browser does not list This app\'s printer', async ({ browser }) => {
  const page = await pageAs(browser);
  await page.goto('/printer');
  await expect(page.getByLabel('Print with')).toBeVisible();
  expect(await page.evaluate(() => typeof (window as unknown as { AioPrinter?: unknown }).AioPrinter)).toBe('undefined');
  await expect(page.getByLabel('Print with').locator('option', { hasText: "This app's printer" })).toHaveCount(0);
  await page.close();
});
