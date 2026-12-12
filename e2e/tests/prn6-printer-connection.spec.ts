import { test, expect, type Browser } from '@playwright/test';
import { signIn } from './support/pos';

// PRN6: on a PC the Set up printer helper first asks how the printer is connected. 'USB cable to this computer (printer
// installed in Windows)' goes straight to the test print through the print window (window.open is faked), never to the
// serial or Bluetooth chooser. Negative: closing the helper after the test print puts the earlier printer setting back.
async function pcPage(browser: Browser) {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    const opened: string[] = [];
    (window as unknown as { __opened: string[] }).__opened = opened;
    window.open = ((url?: string | URL) => { opened.push(String(url)); return null; }) as typeof window.open;
  });
  const page = await context.newPage();
  await signIn(page);
  await page.goto('/printer');
  await expect(page.getByRole('heading', { name: 'Printer on this device' })).toBeVisible({ timeout: 15_000 });
  return { context, page };
}

test('PRN6: USB cable to this computer goes straight to the test print with the print window and is saved', async ({ browser }) => {
  const { context, page } = await pcPage(browser);
  await page.getByRole('button', { name: 'Set up printer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set up printer' });
  await expect(dialog.getByText('How is your printer connected?')).toBeVisible();
  await expect(dialog.getByRole('radio', { name: /Not sure/ })).toBeVisible();
  await dialog.getByRole('radio', { name: /USB cable to this computer/ }).click();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(dialog.getByLabel('Paper width')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Choose printer' })).toHaveCount(0);
  await expect(dialog.getByText(/Margins None/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Print test' }).click();
  await expect(dialog.getByText('Did it print clearly?')).toBeVisible({ timeout: 15_000 });
  const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
  expect(opened, `print window calls: ${opened.join(' | ')}`).toEqual(['/print/test?auto=1']);
  await expect(dialog.getByLabel('Print the bill as soon as it is paid')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Yes, save' }).click();
  await expect(page.getByText('Printer ready. Print bill now prints with one click.')).toBeVisible();
  const route = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.printer') ?? '{}').route as string);
  expect(route).toBe('browser');
  await context.close();
});

test('PRN6 negative: closing the helper after a USB test print puts the earlier printer setting back', async ({ browser }) => {
  const { context, page } = await pcPage(browser);
  await page.evaluate(() => localStorage.setItem('pos.printer', JSON.stringify({ route: 'browser', widthMm: 80 })));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Printer on this device' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Set up printer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set up printer' });
  await dialog.getByRole('radio', { name: /USB cable to this computer/ }).click();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByLabel('Paper width').selectOption('58');
  await dialog.getByRole('button', { name: 'Print test' }).click();
  await expect(dialog.getByText('Did it print clearly?')).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  const raw = await page.evaluate(() => localStorage.getItem('pos.printer'));
  expect(JSON.parse(raw ?? '{}')).toEqual({ route: 'browser', widthMm: 80 });
  await context.close();
});
