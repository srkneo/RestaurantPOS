import { test, expect, type Browser, type Page } from '@playwright/test';
import { addCategory, addItem, ownerApi, placeTakeaway, signIn, uid } from './support/pos';

// PRN5b1: with 'Print the bill as soon as it is paid' ticked and the app printer chosen (window.AioPrinter faked as in PRN5a),
// paying a takeaway bill sends it to the printer once without tapping Print. With the browser print window the boxes are hidden
// and paying opens no print window.
const ADDRESS = '00:11:22:33:44:55';
const id = uid();
const itemName = `Prn5b Dosa ${id}`;

test.beforeAll(async () => {
  const api = await ownerApi();
  const category = await addCategory(api, `Prn5b ${id}`);
  await addItem(api, { name: itemName, price: 80, taxRate: 0, categoryId: category.id });
  await api.dispose();
});

async function appPage(browser: Browser, setting: Record<string, unknown>) {
  const context = await browser.newContext();
  await context.addInitScript((saved) => {
    const w = window as unknown as { AioPrinter: unknown; __printed: string[]; __opened: string[] };
    w.__printed = [];
    w.__opened = [];
    w.AioPrinter = {
      listPaired: () => JSON.stringify([{ name: 'E2E-58', address: '00:11:22:33:44:55' }]),
      print: (_address: string, base64: string) => { w.__printed.push(base64); return 'ok'; },
    };
    window.open = ((url?: string | URL) => { w.__opened.push(String(url)); return null; }) as typeof window.open;
    // Saved once; later page loads keep what the Printer card changed.
    if (localStorage.getItem('pos.printer') === null) localStorage.setItem('pos.printer', JSON.stringify(saved));
  }, setting);
  const page = await context.newPage();
  await signIn(page);
  return { context, page };
}

const printedCount = (page: Page) => page.evaluate(() => (window as unknown as { __printed: string[] }).__printed.length);
const openedWindows = (page: Page) => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);

async function payTakeaway(page: Page, guest: string) {
  await placeTakeaway(page, guest, [itemName]);
  await page.getByRole('button', { name: 'Bill & pay' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Make bill' }).click();
  await dialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(dialog.getByText('Paid in full')).toBeVisible();
  return dialog;
}

test('PRN5b1: the bill prints by itself once when it is paid in full', async ({ browser }) => {
  const { context, page } = await appPage(browser, { route: 'app', widthMm: null, appPrinter: ADDRESS });
  await page.goto('/printer');
  await expect(page.getByRole('heading', { name: 'Printer on this device' })).toBeVisible();
  const autoBill = page.getByLabel('Print the bill as soon as it is paid');
  await expect(autoBill).not.toBeChecked();
  await autoBill.click();
  await expect(autoBill).toBeChecked();
  await expect(page.getByLabel('Print the KOT as soon as the order is placed')).not.toBeChecked();

  await payTakeaway(page, `Prn5b Asha ${id}`);
  // KOT auto-print is off, so the only print is the paid bill.
  await expect.poll(() => printedCount(page), { timeout: 15_000, message: 'paid bill was not sent to the app printer' }).toBe(1);
  expect(await openedWindows(page)).toEqual([]);
  await context.close();
});

test('PRN5b1 negative: with the browser print window the auto-print boxes are hidden and paying opens no print window', async ({ browser }) => {
  const { context, page } = await appPage(browser, { route: 'browser', widthMm: null, autoPrintBill: true, autoPrintKot: true });
  await page.goto('/printer');
  await expect(page.getByRole('heading', { name: 'Printer on this device' })).toBeVisible();
  await expect(page.getByText('Auto-print needs a printer set up on this device.')).toBeVisible();
  await expect(page.getByLabel('Print the bill as soon as it is paid')).toHaveCount(0);
  await expect(page.getByLabel('Print the KOT as soon as the order is placed')).toHaveCount(0);

  const dialog = await payTakeaway(page, `Prn5b Ravi ${id}`);
  await expect(dialog.getByRole('button', { name: 'Print bill' })).toBeVisible();
  expect(await openedWindows(page)).toEqual([]);
  expect(await printedCount(page)).toBe(0);
  await context.close();
});
