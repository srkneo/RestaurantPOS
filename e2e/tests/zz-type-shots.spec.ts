import { test, Browser, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { OWNER_PASSWORD, ok, platformApi, signIn, uid } from './support/pos';

// DEMO1: screenshots per outlet type for the WhatsApp demo videos, not a test.
// Runs only with SHOTS=1 (scripts/type-shots.ps1) and needs the local platform test account.
// Files go to E:\Projects\guide-screens\<folder>\ (next to the repo, never committed). Every step is best effort.
test.skip(process.env.SHOTS !== '1', 'outlet type screenshots only when SHOTS=1');
test.setTimeout(20 * 60 * 1000);

const ROOT = resolve(process.cwd(), '..', '..', 'guide-screens');

interface Item { name: string; button?: string }
interface Group { folder: string; type: string; name: string; items: Item[]; counter: boolean; stock: boolean; kitchen: boolean }

const GROUPS: Group[] = [
  {
    folder: 'bakery', type: 'bakery', name: 'Shree Bakery', counter: true, stock: true, kitchen: false,
    items: [{ name: 'Black Forest Cake', button: '500 g' }, { name: 'Chocolate Pastry' }, { name: 'Veg Puff' }],
  },
  {
    folder: 'dairy', type: 'dairy', name: 'Krishna Dairy', counter: true, stock: true, kitchen: false,
    items: [{ name: 'Paneer', button: '250 g' }, { name: 'Full Cream Milk', button: '500 ml' }, { name: 'Curd', button: '500 g' }],
  },
  {
    folder: 'takeaway', type: 'takeaway-counter', name: 'Spice Corner Takeaway', counter: false, stock: true, kitchen: true,
    items: [{ name: 'Vada Pav' }, { name: 'Pav Bhaji' }, { name: 'Masala Tea' }],
  },
];

async function shot(page: Page, dir: string, name: string, url?: string, before?: () => Promise<void>) {
  try {
    if (url) await page.goto(url);
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    if (before) await before();
    await page.waitForTimeout(800);
    await page.screenshot({ path: resolve(dir, `${name}.png`), fullPage: true });
  } catch (e) {
    console.log(`Screenshot ${dir} ${name} skipped: ${(e as Error).message}`);
  }
}

async function addItem(page: Page, item: Item, dir?: string) {
  const search = page.getByLabel('Search menu');
  await search.fill(item.name);
  await page.getByRole('button', { name: `Add ${item.name}`, exact: true }).click();
  if (item.button) {
    const dialog = page.getByRole('dialog', { name: item.name, exact: true });
    await dialog.waitFor({ state: 'visible', timeout: 10000 });
    if (dir) await shot(page, dir, '02-weight-dialog');
    await dialog.getByRole('button', { name: item.button, exact: true }).click();
    await dialog.waitFor({ state: 'hidden', timeout: 10000 });
  }
  await search.fill('');
}

async function placeOrder(page: Page, group: Group, withShots: string | null) {
  let first = true;
  for (const item of group.items) {
    await addItem(page, item, withShots && first && item.button ? withShots : undefined);
    if (item.button) first = false;
  }
  if (withShots) await shot(page, withShots, '03-cart');
  await page.getByRole('button', { name: 'Place order' }).click();
}

async function createBusiness(group: Group) {
  const email = `demo1-${group.folder}-${uid()}@e2e.local`;
  const platform = await platformApi();
  try {
    const created = await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: group.name,
        outletName: 'Main',
        ownerName: 'Owner',
        ownerEmail: email,
        ownerPassword: OWNER_PASSWORD,
        outletType: group.type,
      },
    }));
    await ok(await platform.post(`/api/platform/tenants/${created.id}/demo`));
  } finally {
    await platform.dispose();
  }
  return email;
}

async function groupShots(browser: Browser, group: Group) {
  const dir = resolve(ROOT, group.folder);
  mkdirSync(dir, { recursive: true });
  const email = await createBusiness(group);

  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  await signIn(page, email, OWNER_PASSWORD);
  await shot(page, dir, '01-pos', '/pos');

  try {
    await placeOrder(page, group, dir);
    const bill = page.getByRole('dialog');
    if (!group.counter) {
      await shot(page, dir, '04-order-placed');
      await page.getByRole('button', { name: 'Bill & pay' }).click();
    }
    await bill.waitFor({ state: 'visible', timeout: 10000 });
    await shot(page, dir, '04-bill');
    await bill.getByRole('button', { name: 'Make bill' }).click();
    await bill.getByRole('heading', { name: /^Bill / }).waitFor({ state: 'visible', timeout: 10000 });
    await shot(page, dir, '05-bill-made');
    await bill.getByRole('button', { name: 'Record payment' }).click();
    await bill.getByText('Paid in full').waitFor({ state: 'visible', timeout: 10000 });
    await shot(page, dir, '06-paid');
    const close = bill.getByRole('button', { name: 'Close' }).first();
    if (await close.isVisible()) await close.click();
  } catch (e) {
    console.log(`Order flow ${group.folder} stopped: ${(e as Error).message}`);
  }

  if (group.kitchen) {
    // Two more orders so the kitchen and token screens are not empty (demo data adds three of today as well).
    for (let i = 0; i < 2; i++) {
      try {
        await page.goto('/pos');
        await placeOrder(page, group, null);
        await page.waitForTimeout(1000);
      } catch (e) {
        console.log(`Extra order ${group.folder} skipped: ${(e as Error).message}`);
      }
    }
    await shot(page, dir, '10-kitchen', '/kitchen');
    await shot(page, dir, '11-tokens', '/tokens');
  }

  await shot(page, dir, '07-orders', '/orders');
  if (group.stock) await shot(page, dir, '08-stock', '/stock');
  await shot(page, dir, '09-day-report', '/reports/day');
  await shot(page, dir, '12-menu', '/admin/menu');
  await page.close();

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await signIn(phone, email, OWNER_PASSWORD);
  await shot(phone, dir, '20-pos-phone', '/pos');
  try {
    await addItem(phone, group.items[group.items.length - 1]);
    await shot(phone, dir, '21-cart-phone');
  } catch (e) {
    console.log(`Phone cart ${group.folder} skipped: ${(e as Error).message}`);
  }
  await phone.close();
}

test('outlet type screenshots', async ({ browser }) => {
  mkdirSync(ROOT, { recursive: true });
  for (const group of GROUPS) {
    try {
      await groupShots(browser, group);
    } catch (e) {
      console.log(`Screenshots for ${group.folder} skipped: ${(e as Error).message}`);
    }
  }
});
