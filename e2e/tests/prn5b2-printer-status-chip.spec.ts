import { test, expect, type Browser } from '@playwright/test';
import { signIn } from './support/pos';

// PRN5b2: when this device prints straight to a printer, the POS shows the printer name with a status dot
// (from pos.printer.lastOk, saved by every direct print in PRN5b1). Tap opens the Printer card. With the browser
// print window there is no chip.
const ADDRESS = '00:11:22:33:44:55';

async function posPage(browser: Browser, setting: Record<string, unknown>, lastOk: string | null) {
  const context = await browser.newContext();
  await context.addInitScript(({ saved, last }) => {
    (window as unknown as { AioPrinter: unknown }).AioPrinter = {
      listPaired: () => JSON.stringify([{ name: 'E2E-58', address: '00:11:22:33:44:55' }]),
      print: () => 'ok',
    };
    // Saved once; later page loads keep what the page changed.
    if (localStorage.getItem('pos.printer') === null) {
      localStorage.setItem('pos.printer', JSON.stringify(saved));
      if (last !== null) localStorage.setItem('pos.printer.lastOk', last);
    }
  }, { saved: setting, last: lastOk });
  const page = await context.newPage();
  await signIn(page);
  await page.goto('/pos');
  await expect(page.getByRole('button', { name: 'Takeaway', exact: true })).toBeVisible();
  return { context, page };
}

test('PRN5b2: a failed last print shows a red chip with Print failed, and tapping it opens the Printer card', async ({ browser }) => {
  const { context, page } = await posPage(browser, { route: 'app', widthMm: null, appPrinter: ADDRESS }, 'false');
  const chip = page.getByRole('button', { name: 'E2E-58: Last print failed – tap to test' });
  await expect(chip).toBeVisible();
  await expect(chip.getByText('Print failed')).toBeVisible();
  await chip.click();
  await expect(page.getByRole('heading', { name: 'Printer on this device' })).toBeVisible();
  await context.close();
});

test('PRN5b2: a good last print shows the printer name without Print failed', async ({ browser }) => {
  const { context, page } = await posPage(browser, { route: 'app', widthMm: null, appPrinter: ADDRESS }, 'true');
  const chip = page.getByRole('button', { name: 'E2E-58: Last print worked' });
  await expect(chip).toBeVisible();
  await expect(chip.getByText('E2E-58')).toBeVisible();
  await expect(page.getByText('Print failed')).toHaveCount(0);
  await context.close();
});

test('PRN5b2 negative: with the browser print window there is no printer chip', async ({ browser }) => {
  const { context, page } = await posPage(browser, { route: 'browser', widthMm: null }, 'false');
  await expect(page.getByRole('button', { name: /^E2E-58:/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /This app's printer:/ })).toHaveCount(0);
  await expect(page.getByText('Print failed')).toHaveCount(0);
  await context.close();
});
