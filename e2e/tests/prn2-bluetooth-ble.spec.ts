import { test, expect } from '@playwright/test';
import { pageAs, signIn } from './support/pos';

// PRN2: the Bluetooth (BLE) route is offered only when the browser has Web Bluetooth. A real printer is Mahesh's manual test.
test('PRN2: Bluetooth printer (BLE) is listed exactly when the browser has Web Bluetooth', async ({ browser }) => {
  const page = await pageAs(browser);
  await page.goto('/printer');
  const hasBluetooth = await page.evaluate(() => !!(navigator as Navigator & { bluetooth?: unknown }).bluetooth);
  const option = page.getByLabel('Print with').locator('option', { hasText: 'Bluetooth printer (BLE)' });
  await expect(option).toHaveCount(hasBluetooth ? 1 : 0);
  await page.close();
});

test('PRN2 negative: without Web Bluetooth (like an iPhone) the BLE route is not offered', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'bluetooth', { get: () => undefined, configurable: true });
  });
  const page = await context.newPage();
  await signIn(page);
  await page.goto('/printer');
  await expect(page.getByLabel('Print with')).toBeVisible();
  await expect(page.getByLabel('Print with').locator('option', { hasText: 'Bluetooth printer (BLE)' })).toHaveCount(0);
  await context.close();
});
