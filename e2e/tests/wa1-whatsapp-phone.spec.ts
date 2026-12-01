import { test, expect, type Browser, type Page } from '@playwright/test';
import { addCategory, addItem, addOnPos, ownerApi, signIn, uid, uniquePhone } from './support/pos';

// WA1: Send on WhatsApp opens wa.me/91<number> directly if known, or asks once and saves it on that bill.
const id = uid();
const itemName = `Wa1 Chai ${id}`;

async function trackedPage(browser: Browser) {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url?: string | URL) => { (window as unknown as { __opened: string[] }).__opened.push(String(url)); return null; }) as typeof window.open;
  });
  const page = await context.newPage();
  await signIn(page);
  return page;
}

const opened = (page: Page) => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);

test.beforeAll(async () => {
  const api = await ownerApi();
  const category = await addCategory(api, `Wa1 ${id}`);
  await addItem(api, { name: itemName, price: 30, taxRate: 0, categoryId: category.id });
});

test('WA1 takeaway with phone sends directly on WhatsApp', async ({ browser }) => {
  const page = await trackedPage(browser);
  const phone = uniquePhone('9');

  await page.goto('/pos');
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByLabel('Customer name').fill(`Wa1 Asha ${id}`);
  await page.getByLabel('Phone (optional)').fill(phone);
  await addOnPos(page, itemName);
  await page.getByRole('button', { name: 'Place order' }).click();
  await page.getByRole('button', { name: 'Bill & pay' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Make bill' }).click();
  await dialog.getByRole('button', { name: 'Send on WhatsApp' }).click();

  await expect.poll(async () => (await opened(page)).find((u) => u.startsWith('https://wa.me/')) ?? '')
    .toMatch(new RegExp(`^https://wa\\.me/91${phone}\\?text=`));
  await expect(page.getByRole('dialog', { name: 'Customer WhatsApp number' })).toHaveCount(0);

  // WA2: WhatsApp message includes a signed /bill/<token> link that opens the printed bill with no login.
  const waUrl = (await opened(page)).find((u) => u.startsWith('https://wa.me/'))!;
  const waText = decodeURIComponent(waUrl.split('?text=')[1]);
  const linkMatch = waText.match(/https?:\/\/\S+\/bill\/\S+/);
  expect(linkMatch).not.toBeNull();

  const guestContext = await browser.newContext();
  const guestPage = await guestContext.newPage();
  await guestPage.goto(linkMatch![0]);
  await expect(guestPage.getByTestId('bill-receipt')).toBeVisible();
  await expect(guestPage.getByTestId('bill-receipt')).toContainText(itemName);
  await expect(guestPage.getByRole('button', { name: 'Print' })).toBeVisible();

  await guestPage.goto(`${new URL(linkMatch![0]).origin}/bill/not-a-valid-token`);
  await expect(guestPage.getByText('This bill link does not work any more.')).toBeVisible();
  await guestContext.close();
});

test('WA1 bill without phone asks, refuses bad number, and saves cleaned number for next send', async ({ browser }) => {
  const page = await trackedPage(browser);
  const phone = uniquePhone('8');

  await page.goto('/pos');
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByLabel('Customer name').fill(`Wa1 Ravi ${id}`);
  await addOnPos(page, itemName);
  await page.getByRole('button', { name: 'Place order' }).click();
  await page.getByRole('button', { name: 'Bill & pay' }).click();

  const billDialog = page.getByRole('dialog');
  await billDialog.getByRole('button', { name: 'Make bill' }).click();
  await billDialog.getByRole('button', { name: 'Send on WhatsApp' }).click();

  const ask = page.getByRole('dialog', { name: 'Customer WhatsApp number' });
  await expect(ask).toBeVisible();
  await ask.getByLabel('Customer WhatsApp number').fill('5123456789');
  await ask.getByRole('button', { name: 'Send' }).click();
  await expect(ask.getByText('Enter a 10-digit mobile number')).toBeVisible();
  expect(await opened(page)).toEqual([]);

  await ask.getByLabel('Customer WhatsApp number').fill(`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`);
  await ask.getByRole('button', { name: 'Send' }).click();

  await expect.poll(async () => (await opened(page)).filter((u) => u.startsWith(`https://wa.me/91${phone}?text=`)).length).toBe(1);
  await expect(page.getByRole('dialog', { name: 'Customer WhatsApp number' })).toHaveCount(0);

  await billDialog.getByRole('button', { name: 'Send on WhatsApp' }).click();
  await expect.poll(async () => (await opened(page)).filter((u) => u.startsWith(`https://wa.me/91${phone}?text=`)).length).toBe(2);
  await expect(page.getByRole('dialog', { name: 'Customer WhatsApp number' })).toHaveCount(0);
});
