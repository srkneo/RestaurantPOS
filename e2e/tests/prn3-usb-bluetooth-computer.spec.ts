import { test, expect } from '@playwright/test';
import { pageAs, signIn } from './support/pos';

const ROUTE = 'USB or Bluetooth printer on this computer';

// PRN3: offered on desktop Chrome/Edge where Web Serial or WebUSB exists. A real printer is Mahesh's manual test.
test('PRN3: the USB or Bluetooth printer route is listed on a desktop exactly when Web Serial or WebUSB exists', async ({ browser }) => {
  const page = await pageAs(browser);
  await page.goto('/printer');
  const has = await page.evaluate(() => {
    const n = navigator as Navigator & { serial?: unknown; usb?: unknown };
    return !!n.serial || !!n.usb;
  });
  const select = page.getByLabel('Print with');
  await expect(select.locator('option', { hasText: ROUTE })).toHaveCount(has ? 1 : 0);
  if (has) {
    await select.selectOption({ label: ROUTE });
    await expect(page.getByRole('button', { name: 'Choose printer' })).toBeVisible();
    await expect(page.getByLabel('Speed (baud)')).toBeVisible();
  }
  await page.close();
});

test('PRN3 negative: an Android phone without Web Serial does not list it', async ({ browser }) => {
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
  });
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'serial', { get: () => undefined, configurable: true });
  });
  const page = await context.newPage();
  await signIn(page);
  await page.goto('/printer');
  await expect(page.getByLabel('Print with')).toBeVisible();
  await expect(page.getByLabel('Print with').locator('option', { hasText: ROUTE })).toHaveCount(0);
  await context.close();
});
