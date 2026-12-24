import { test, expect, type Page } from '@playwright/test';
import { signIn } from './support/pos';
import { groceryShop, openCounter, staffOf } from './support/grocery';

// WIN1b (22 Dec 2026): printing inside the AllInOne POS app for Windows. The app's side (window.allInOnePos and
// chrome.webview) is played by a small script, so these tests run on any computer; the app itself is tested in windows/.
type Sent = { type: string; id: string; printer?: string; bytes?: string; html?: string; widthMm?: number };

async function windowsApp(page: Page, edition: 'grocery' | 'restaurant') {
  await page.addInitScript((kind) => {
    const w = window as unknown as { __sent: unknown[]; __answer: Record<string, unknown>; __prints: number; allInOnePos: unknown; chrome: unknown };
    w.__sent = [];
    w.__answer = { ok: true };
    w.__prints = 0;
    window.print = () => { w.__prints += 1; };
    const listeners = new Set<(e: unknown) => void>();
    w.allInOnePos = Object.freeze({ platform: 'windows', version: '3.2.1', edition: kind, shop: false,
      printers: [{ name: 'RP-80 Printer', isDefault: false, receipt: true }, { name: 'HP LaserJet', isDefault: true, receipt: false }] });
    const webview = {
      addEventListener: (_: string, f: (e: unknown) => void) => listeners.add(f),
      removeEventListener: (_: string, f: (e: unknown) => void) => listeners.delete(f),
      postMessage: (text: string) => {
        const message = JSON.parse(text);
        w.__sent.push(message);
        setTimeout(() => listeners.forEach((f) => f({ data: { id: message.id, ...w.__answer } })), 10);
      },
    };
    Object.defineProperty(window, 'chrome', { value: { webview }, configurable: true });
  }, edition);
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as { __sent: Sent[] }).__sent);
const prints = (page: Page) => page.evaluate(() => (window as unknown as { __prints: number }).__prints);
const answer = (page: Page, value: object) => page.evaluate((v) => { (window as unknown as { __answer: object }).__answer = v; }, value);

test('WIN1b: a grocery bill prints by itself on the PC printer, again with Print bill, and says when the printer is off', async ({ page }) => {
  test.setTimeout(90_000);
  const shop = await groceryShop('GE2E Win', { products: ['biscuits'] });
  const cashier = await staffOf(shop, 'cashier');
  await windowsApp(page, 'grocery');
  await page.addInitScript(() => localStorage.setItem('pos.printer', JSON.stringify({ route: 'windows-app', windowsPrinter: 'RP-80 Printer', windowsReceipt: true, autoPrintBill: true })));
  await openCounter(page, cashier.email, cashier.password);
  // The right app for this business: no note about the other one.
  await expect(page.getByTestId('windows-edition-note')).toHaveCount(0);

  await page.locator('.retail-scan input').fill('8901000000033');
  await page.locator('.retail-scan input').press('Enter');
  await page.locator('.retail-side button.btn-success').click();
  await page.locator('#retail-cash').fill('30');
  await page.locator('.pos-dialog button[type=submit]').click();
  await expect(page.getByTestId('retail-receipt')).toBeVisible({ timeout: 10_000 });
  await expect.poll(async () => (await sent(page)).length).toBe(1);
  const [bill] = await sent(page);
  expect(bill).toMatchObject({ type: 'print', printer: 'RP-80 Printer', widthMm: 80 });
  const bytes = Buffer.from(bill.bytes ?? '', 'base64');
  // ESC @ first, a picture of the bill (GS v 0) with something printed in it, and the cut at the end.
  expect(bytes.subarray(0, 2)).toEqual(Buffer.from([0x1b, 0x40]));
  const picture = bytes.indexOf(Buffer.from([0x1d, 0x76, 0x30]));
  expect(picture).toBeGreaterThan(0);
  expect(bytes.subarray(picture + 8).filter((b) => b !== 0).length).toBeGreaterThan(500);
  expect(await prints(page)).toBe(0);

  await page.getByRole('button', { name: 'Print bill' }).click();
  await expect.poll(async () => (await sent(page)).length).toBe(2);
  expect(await prints(page)).toBe(0);

  // Neg: the printer is off. The cashier is told and can still use the print window.
  await answer(page, { ok: false, code: 'windowsOffline' });
  await page.getByRole('button', { name: 'Print bill' }).click();
  await expect(page.getByText('The printer is off or not connected to this PC.')).toBeVisible();
  await page.getByRole('button', { name: 'Use print window' }).click();
  await expect.poll(() => prints(page)).toBe(1);
});

test('WIN1b: Set up printer lists the printers of the PC; an office printer gets the page', async ({ page }) => {
  await windowsApp(page, 'restaurant');
  await signIn(page);
  await page.goto('/printer');
  await page.getByRole('button', { name: 'Set up printer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set up printer' });
  await expect(dialog.getByRole('radio', { name: /Printer installed in Windows/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByLabel('Choose a printer installed in Windows').selectOption('HP LaserJet');
  await expect(dialog.getByLabel(/^Receipt printer/)).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Print test' }).click();
  await expect(dialog.getByText('Did it print clearly?')).toBeVisible({ timeout: 15_000 });
  const list = await sent(page);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ type: 'print', printer: 'HP LaserJet' });
  expect(list[0].html).toContain('<!doctype html>');
  await dialog.getByRole('button', { name: 'Yes, save' }).click();
  await expect(page.getByLabel('Choose a printer installed in Windows')).toHaveValue('HP LaserJet');
});

test('WIN1b neg: in a browser nothing of this shows and the grocery bill opens the print window', async ({ page }) => {
  const shop = await groceryShop('GE2E Win', { products: ['biscuits'] });
  const cashier = await staffOf(shop, 'cashier');
  await page.addInitScript(() => {
    const w = window as unknown as { __prints: number };
    w.__prints = 0;
    window.print = () => { w.__prints += 1; };
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'windows-app', windowsPrinter: 'RP-80 Printer', autoPrintBill: true }));
  });
  await openCounter(page, cashier.email, cashier.password);
  await page.locator('.retail-scan input').fill('8901000000033');
  await page.locator('.retail-scan input').press('Enter');
  await page.locator('.retail-side button.btn-success').click();
  await page.locator('#retail-cash').fill('30');
  await page.locator('.pos-dialog button[type=submit]').click();
  await expect(page.getByTestId('retail-receipt')).toBeVisible({ timeout: 10_000 });
  expect(await prints(page)).toBe(0);
  await page.getByRole('button', { name: 'Print bill' }).click();
  expect(await prints(page)).toBe(1);
  await page.goto('/printer');
  await expect(page.getByLabel('Print with').locator('option', { hasText: 'Printer on this Windows PC' })).toHaveCount(0);
});
