import { test, APIRequestContext, Locator, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { GSTIN, putBilling, putStore } from './support/biz';
import { groceryShop, scan, sell } from './support/grocery';
import { OWNER_PASSWORD, addOnPos, ownerApi, platformApi, signIn } from './support/pos';

// The pictures of the public user guide, not a test (GUIDE2, 28 Dec 2026): runs only with SHOTS=1 (scripts/guide-shots.ps1), after
// seed-data, and writes docs/user-guide/img/<name>.jpg. The guide pages show them with ![what it shows](img/<name>.jpg).
// Sample data only, never a real shop. Every picture is best effort, so one changed screen never stops the others.
test.skip(process.env.SHOTS !== '1', 'guide pictures only when SHOTS=1');
test.setTimeout(10 * 60 * 1000);

const OUT = process.env.SHOTS_DIR ?? resolve(process.cwd(), '..', 'docs', 'user-guide', 'img');
const INDIA = { locale: 'en-IN', timezoneId: 'Asia/Kolkata' };
const DESKTOP = { ...INDIA, viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1.25 };
const PHONE = { ...INDIA, viewport: { width: 390, height: 760 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true };
const two = (n: number) => String(n).padStart(2, '0');
const local = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

async function shot(page: Page, name: string, url: string | null, before?: () => Promise<Locator | void>) {
  try {
    if (url) await page.goto(url);
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    const part = before ? await before() : undefined;
    await page.addStyleTag({ content: 'footer{display:none}' }); // the version line changes with every release
    await page.waitForTimeout(700);
    await (part ?? page).screenshot({ path: resolve(OUT, `${name}.jpg`), type: 'jpeg', quality: 82, animations: 'disabled' });
  } catch (e) {
    console.log(`Picture ${name} skipped: ${(e as Error).message}`);
  }
}

async function restaurantData(api: APIRequestContext) {
  // A plain restaurant: only the features of that type, and none of the four dishes of an empty installation.
  const store = await putStore(api, { restaurantName: 'Spice Garden', address: 'Station Road, Vadodara', phone: '9825012345', gstin: GSTIN });
  if (!store.ok()) console.log(`Store: ${await store.text()}`);
  await putBilling(api, { taxMode: 'Regular', pricesIncludeTax: true, upiId: 'spicegarden@upi', upiName: 'Spice Garden' });
  const platform = await platformApi();
  const mine = (await (await platform.get('/api/platform/tenants')).json()).find((t: { name: string }) => t.name === 'Spice Garden');
  if (mine) await platform.put(`/api/platform/tenants/${mine.id}/features`, { data: { outletType: 'restaurant' } });
  await platform.dispose();
  for (const i of await (await api.get('/api/admin/menu/items')).json()) {
    if (['Classic Burger', 'Caesar Salad', 'Fries', 'Coke'].includes(i.name)) await api.delete(`/api/admin/menu/items/${i.id}`);
  }
  for (const c of await (await api.get('/api/admin/menu/categories')).json()) {
    if (c.name === 'Mains' || c.name === 'Sides') await api.put(`/api/admin/menu/categories/${c.id}`, { data: { name: c.name, sortOrder: c.sortOrder, isActive: false } });
  }
  await api.put('/api/admin/tables/qr-setting', { data: { enabled: true } });
  const add = async (name: string, unit: string, quantity: number, lowLevel: number) => {
    const res = await api.post('/api/stock', { data: { name, unit, quantity, lowLevel } });
    return res.ok() ? (await res.json()).id : null;
  };
  await add('Milk', 'l', 12, 5);
  await add('Paneer', 'kg', 1.5, 2);
  await add('Sugar', 'kg', 10, 2);
  await add('Paper cups', 'pcs', 400, 100);
  const tables: { id: number }[] = await (await api.get('/api/tables')).json();
  const soon = new Date(Date.now() + 90 * 60000);
  const at = { date: local(soon), time: `${two(soon.getHours())}:${two(soon.getMinutes())}` };
  await api.post('/api/reservations', { data: { customerName: 'Patel family', phone: '98250 12345', people: 4, ...at, tableId: tables.at(-1)?.id, note: 'Birthday' } });
  await api.post('/api/reservations', { data: { customerName: 'Shah', people: 2, ...at, note: 'Window seat' } });
}

test('guide pictures: restaurant', async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const api = await ownerApi();
  await restaurantData(api).catch((e) => console.log(`Extra sample data skipped: ${(e as Error).message}`));

  const page = await browser.newPage(DESKTOP);
  await signIn(page);
  await page.goto('/pos');
  await page.getByRole('button', { name: 'Not now' }).click({ timeout: 5000 }).catch(() => {}); // the line about the printer
  await shot(page, 'setup-checklist', '/admin/setup');
  await shot(page, 'billing-settings', '/admin/billing');
  await shot(page, 'menu-page', '/admin/menu', async () => {
    await page.locator('#menu-search').fill('Paneer');
    const row = page.getByRole('row', { name: /Paneer Butter Masala/ });
    await row.scrollIntoViewIfNeeded();
    await row.getByRole('button', { name: 'More' }).click();
  });
  await shot(page, 'pos', '/pos', async () => {
    await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
    await page.getByLabel('Customer name').fill('Ravi');
    for (const dish of ['Paneer Tikka', 'Butter Naan', 'Sweet Lassi']) await addOnPos(page, dish);
  });
  await page.setViewportSize({ width: 1280, height: 900 }); // the whole payment with its button
  await shot(page, 'bill-window', null, async () => {
    await page.getByRole('button', { name: 'Place order' }).click();
    await page.getByRole('button', { name: 'Bill & pay' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Make bill' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'UPI', exact: true }).click();
  });
  await page.setViewportSize(DESKTOP.viewport);
  await shot(page, 'table-grid', '/pos', async () => { await page.locator('#pos-table').click(); });
  await shot(page, 'kitchen', '/kitchen');
  await shot(page, 'token-screen', '/tokens');
  await shot(page, 'day-close', '/day-close');
  await shot(page, 'stock', '/stock');
  await shot(page, 'reservations', '/reservations');
  await shot(page, 'reports', '/admin/reports');
  await page.close();

  const codes: { token: string }[] = await (await api.get('/api/admin/tables/qr')).json().catch(() => []);
  const phone = await browser.newPage(PHONE);
  await shot(phone, 'guest-menu', `/t/${codes.at(-1)?.token}`);
  await phone.close();
});

test('guide pictures: grocery', async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const shop = await groceryShop('Kirana', { stock: true, customers: true, discounts: true, offers: true });
  await putStore(shop.api, { restaurantName: 'Krishna Kirana' });
  const { salt, butter, rice, detergent } = shop.p;
  await sell(shop.api, [[salt, 2], [butter, 3]]).catch(() => {});
  await sell(shop.api, [[rice, 1], [detergent, 1]], { khata: 550, customerId: shop.c.ramesh.id }).catch((e) => console.log(e.message));
  await sell(shop.api, [[salt, 4], [butter, 2]], { khata: 100, cash: 107, customerId: shop.c.sita.id }).catch((e) => console.log(e.message));

  const page = await browser.newPage(DESKTOP);
  await signIn(page, shop.email, OWNER_PASSWORD);
  await shot(page, 'grocery-counter', '/retail/billing', async () => {
    for (const code of ['8901000000019', '8901000000026', '8901000000064', '8901000000033', '8901000000033']) await scan(page, code);
  });
  await shot(page, 'grocery-payment', null, async () => { await page.getByRole('button', { name: 'Take payment' }).click(); });
  await shot(page, 'grocery-products', '/retail/products');
  await shot(page, 'grocery-stock', '/retail/stock');
  await shot(page, 'grocery-supplier-bill', '/retail/purchases');
  await shot(page, 'grocery-khata', '/retail/khata');
  await shot(page, 'grocery-reports', '/retail/reports');
  await page.close();
});
