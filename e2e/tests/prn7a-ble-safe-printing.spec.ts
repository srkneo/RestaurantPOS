import { test, expect } from '@playwright/test';
import { signIn } from './support/pos';

// PRN7a: the Bluetooth printer card shows Bluetooth speed (Safe by default) instead of the raw chunk size.
// A fake Web Bluetooth and an old saved chunk size of 180 are set before the page loads; a real printer is Mahesh's test.
test('PRN7a: Bluetooth speed shows Safe for an old chunk size of 180, and Chunk size is gone', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'bluetooth', {
      get: () => ({ requestDevice: async () => ({ name: 'BT-58', gatt: {} }), getDevices: async () => [] }),
      configurable: true,
    });
    try {
      localStorage.setItem('pos.printer', JSON.stringify({ route: 'ble', chunkSize: 180, deviceName: 'BT-58' }));
    } catch {
      // about:blank has no storage
    }
  });
  const page = await context.newPage();
  await signIn(page);
  await page.goto('/printer');
  await expect(page.getByLabel('Bluetooth speed')).toBeVisible();
  await expect(page.getByLabel('Bluetooth speed').locator('option:checked')).toHaveText('Safe (best for most printers)');
  await expect(page.getByText('If the printer prints symbols or does not stop, choose Safe.')).toBeVisible();
  await expect(page.getByText('Chunk size')).toHaveCount(0);
  await context.close();
});

test('PRN7a negative: without Web Bluetooth there is no Bluetooth speed setting', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'bluetooth', { get: () => undefined, configurable: true });
  });
  const page = await context.newPage();
  await signIn(page);
  await page.goto('/printer');
  await expect(page.getByLabel('Print with')).toBeVisible();
  await expect(page.getByLabel('Bluetooth speed')).toHaveCount(0);
  await context.close();
});
