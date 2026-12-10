import { test, expect, type Browser } from '@playwright/test';
import { signIn } from './support/pos';

// PRN5a: one-minute printer setup from the POS banner, in our Android app (faked with window.AioPrinter).
async function appPage(browser: Browser) {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    const w = window as unknown as { AioPrinter: unknown; __printed: string[] };
    w.__printed = [];
    w.AioPrinter = {
      listPaired: () => JSON.stringify([{ name: 'E2E-58', address: '00:11:22:33:44:55' }]),
      print: (_address: string, base64: string) => { w.__printed.push(base64); return 'ok'; },
    };
    const opened: string[] = [];
    (window as unknown as { __opened: string[] }).__opened = opened;
    window.open = ((url?: string | URL) => { opened.push(String(url)); return null; }) as typeof window.open;
  });
  const page = await context.newPage();
  await signIn(page);
  return { context, page };
}

test('PRN5a: POS banner -> Set up printer -> app printer recommended -> choose -> test print -> Yes saves', async ({ browser }) => {
  const { context, page } = await appPage(browser);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/pos');
  const banner = page.getByTestId('printer-banner');
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await banner.getByRole('button', { name: 'Set up printer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set up printer' });
  await expect(dialog.getByText('Recommended for this device')).toBeVisible();
  await expect(dialog.getByRole('radio', { name: /This app's printer/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByLabel('Choose a paired printer').selectOption('00:11:22:33:44:55');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Print test' }).click();
  await expect(dialog.getByText('Did it print clearly?')).toBeVisible({ timeout: 15_000 });
  const printed = await page.evaluate(() => (window as unknown as { __printed: string[] }).__printed.length);
  const notes = (await page.locator('[role="alert"], [role="status"], .toast').allInnerTexts()).map((s) => s.replace(/\s+/g, ' '));
  const state = await page.evaluate(() => JSON.stringify({
    setting: localStorage.getItem('pos.printer'),
    opened: (window as unknown as { __opened: string[] }).__opened,
    hasApp: typeof (window as unknown as { AioPrinter?: { print?: unknown } }).AioPrinter?.print,
  }));
  const why = `Error: test print reached the app printer ${printed} times; state: ${state}; messages: ${notes.join(' | ')}; console: ${errors.join(' | ').replace(/\s+/g, ' ')}`;
  expect(printed, why).toBe(1);
  await dialog.getByRole('button', { name: 'Yes, save' }).click();
  await expect(page.getByText('Printer ready. Print bill now prints with one click.')).toBeVisible();
  await expect(banner).toHaveCount(0);
  await context.close();
});

test('PRN5a negative: after Not now the banner stays away on reload', async ({ browser }) => {
  const { context, page } = await appPage(browser);
  await page.goto('/pos');
  const banner = page.getByTestId('printer-banner');
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await banner.getByRole('button', { name: 'Not now' }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Search menu')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('printer-banner')).toHaveCount(0);
  await context.close();
});
