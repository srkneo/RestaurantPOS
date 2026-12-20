import { test, expect, request, type Browser, type Page } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, PLATFORM_EMAIL, PLATFORM_PASSWORD, ok, pageAs, platformApi, signIn, uid } from './support/pos';
import { apiAs, expectRefused, newBusiness } from './support/biz';
import { addProduct, groceryShop, qtyOf, rs, scan, scanBox, sell, staffOf, total, SPARE, type Shop } from './support/grocery';

// GE2E01 (Mahesh, 15 Dec 2026): grocery test plan section 1 (GTYP-01 to GTYP-18).
// Spec: v2.5-6RTL06-grocery-outlet-type.txt (outlet type, full price tier, home page), LCH1a (regularMonthly/regularYearly
// on /api/subscription), RTL04b (counter labels). Platform and subscription screen labels are the ones in en.json today.

const OFF = 'This feature is not in your plan. Ask your provider to switch it on.';
const GROCERY = 'Grocery store or supermarket';
// RTL06: the 14 outlet types in order, grocery last (en.json outletTypes.*).
const TYPE_KEYS = ['restaurant', 'cafe', 'takeaway-counter', 'cloud-kitchen', 'bakery', 'dairy', 'sweet-shop', 'ice-cream-parlour', 'juice-bar', 'tea-stall', 'pan-shop', 'food-truck', 'fruit-veg-shop', 'grocery'];
const TYPE_NAMES = ['Restaurant', 'Cafe', 'Takeaway counter', 'Cloud kitchen', 'Bakery', 'Dairy', 'Sweet and farsan shop', 'Ice-cream parlour', 'Juice bar', 'Tea and coffee stall', 'Pan shop', 'Food truck', 'Fruit and vegetable shop', GROCERY];
const FULL_FOR = 'Restaurant, café or cloud kitchen with tables and kitchen screen, or a grocery store or supermarket with scan billing, stock and supplier bills.';
const HOMES = ['/pos', '/retail/billing', '/kitchen', '/platform'];

// Signs in on a fresh browser context and returns the page the app opened by itself after sign-in.
async function landingOf(browser: Browser, email: string, password: string) {
  const page = await pageAs(browser, email, password);
  try {
    await page.waitForURL((u) => HOMES.includes(u.pathname), { timeout: 10_000 });
    return new URL(page.url()).pathname;
  } finally {
    await page.context().close();
  }
}

// Every entry of the main menu: plain links, group names, and the links inside each group (opened one by one).
async function menuEntries(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  const names = new Set<string>();
  const addLinks = async () => { for (const text of await nav.getByRole('link').allInnerTexts()) names.add(text.trim()); };
  await addLinks();
  const toggles = nav.locator('button.pos-nav-toggle');
  const count = await toggles.count();
  for (let i = 0; i < count; i++) {
    names.add((await toggles.nth(i).innerText()).trim());
    await toggles.nth(i).click();
    await addLinks();
    await toggles.nth(i).click();
  }
  return [...names];
}

async function subscriptionOf(email: string) {
  const api = await apiAs(email, OWNER_PASSWORD);
  try {
    return await ok(await api.get('/api/subscription'));
  } finally {
    await api.dispose();
  }
}

// Test Kirana for the read-only checks: a grocery store with Salt 1 kg.
let kirana: Shop;
test.beforeAll(async () => {
  kirana = await groceryShop('GE2E Typ', { products: ['salt'] });
});

test('GTYP-01 platform owner adds two grocery businesses on the Add business form', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await page.goto('/platform');
  const platform = await platformApi();
  try {
    for (const label of ['Test Kirana', 'Other Kirana']) {
      const id = uid();
      const name = `GE2E Typ ${label} ${id}`;
      await page.getByRole('button', { name: 'Add business' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add business' });
      await dialog.getByLabel('Outlet type').selectOption({ label: GROCERY });
      await dialog.getByLabel('Business name').fill(name);
      await dialog.getByLabel('First outlet name').fill('Main');
      await dialog.getByLabel("Owner's name").fill('Kirana Owner');
      await dialog.getByLabel("Owner's email (used to sign in)").fill(`ge2e-typ-${id}@e2e.local`);
      await dialog.getByLabel("Owner's first password").fill(OWNER_PASSWORD);
      await dialog.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByText('Business added. The owner can sign in now.').first()).toBeVisible();
      await expect(dialog).toHaveCount(0);

      // The list shows the type by its name.
      await page.getByLabel('Search businesses').fill(name);
      await expect(page.getByRole('row').filter({ hasText: name })).toContainText(GROCERY);

      const tenants: Array<{ name: string; outletType: string; capabilities: string[] }> = await ok(await platform.get('/api/platform/tenants'));
      const made = tenants.find((t) => t.name === name);
      expect(made?.outletType).toBe('grocery');
      expect(made?.capabilities).toContain('retail');
      await page.getByLabel('Search businesses').fill('');
    }
  } finally {
    await platform.dispose();
  }
});

test('GTYP-02 the outlet type list ends with Grocery store or supermarket, in English, Gujarati and Hindi', async ({ page }) => {
  // API: 14 types, the earlier 13 in their old order.
  const platform = await platformApi();
  try {
    const types: { types: Array<{ key: string; name: string }> } = await ok(await platform.get('/api/platform/outlet-types'));
    expect(types.types.map((t) => t.key)).toEqual(TYPE_KEYS);
    expect(types.types.at(-1)?.name).toBe(GROCERY);
  } finally {
    await platform.dispose();
  }

  await signIn(page, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  const options = page.locator('#platform-type option');
  const openList = async (addLabel: string) => {
    await page.goto('/platform');
    await page.getByRole('button', { name: addLabel, exact: true }).click();
    await expect(options).toHaveCount(TYPE_KEYS.length + 1); // + "Choose the outlet type"
    return (await options.allInnerTexts()).slice(1).map((s) => s.trim());
  };
  expect(await openList('Add business')).toEqual(TYPE_NAMES);

  await page.evaluate(() => localStorage.setItem('pos.lang', 'gu'));
  const gu = await openList('બિઝનેસ ઉમેરો');
  expect(gu.slice(-2)).toEqual(['ફળ અને શાકભાજીની દુકાન', 'કરિયાણાની દુકાન અથવા સુપરમાર્કેટ']);
  expect(gu[0]).toBe('રેસ્ટોરન્ટ');

  await page.evaluate(() => localStorage.setItem('pos.lang', 'hi'));
  const hi = await openList('व्यवसाय जोड़ें');
  expect(hi.slice(-2)).toEqual(['फल और सब्ज़ी की दुकान', 'किराना स्टोर या सुपरमार्केट']);
  expect(hi[0]).toBe('रेस्टोरेंट');
});

test('GTYP-03 owner sign-in opens the grocery counter', { tag: '@grocery-smoke' }, async ({ page }) => {
  await signIn(page, kirana.email, OWNER_PASSWORD);
  await expect(page).toHaveURL(/\/retail\/billing$/);
  await expect(scanBox(page)).toBeVisible();
});

test('GTYP-04 cashier and manager sign-in open the grocery counter', { tag: '@grocery-smoke' }, async ({ browser }) => {
  // The RTL06 unit test covers owner and cashier; a manager (also a POS role) is expected to land the same way.
  const cashier = await staffOf(kirana, 'cashier');
  const manager = await staffOf(kirana, 'manager');
  expect(await landingOf(browser, cashier.email, cashier.password)).toBe('/retail/billing');
  expect(await landingOf(browser, manager.email, manager.password)).toBe('/retail/billing');
});

test('GTYP-05 a restaurant (even with grocery billing on) and a dairy still open the POS', { tag: '@grocery-smoke' }, async ({ browser }) => {
  test.setTimeout(120_000);
  const restaurant = await newBusiness('GE2E Typ Restaurant', { type: 'restaurant' });
  const dairy = await newBusiness('GE2E Typ Dairy', { type: 'dairy' });
  expect(await landingOf(browser, restaurant.email, OWNER_PASSWORD)).toBe('/pos');

  // Platform owner switches on Grocery billing for the restaurant; it keeps its tables.
  const platform = await platformApi();
  try {
    const tenants: Array<{ id: number; capabilities: string[] }> = await ok(await platform.get('/api/platform/tenants'));
    const caps = tenants.find((t) => t.id === restaurant.id)!.capabilities;
    expect(caps).toContain('tables');
    await ok(await platform.put(`/api/platform/tenants/${restaurant.id}/features`, { data: { outletType: 'custom', capabilities: [...caps, 'retail'] } }));
  } finally {
    await platform.dispose();
  }
  const now: string[] = (await ok(await restaurant.api.get('/api/me/capabilities'))).capabilities;
  expect(now).toEqual(expect.arrayContaining(['tables', 'retail']));
  expect(await landingOf(browser, restaurant.email, OWNER_PASSWORD)).toBe('/pos');
  expect(await landingOf(browser, dairy.email, OWNER_PASSWORD)).toBe('/pos');
});

test('GTYP-06 a kitchen-only user of a grocery store opens /kitchen, not the grocery counter', async ({ browser }) => {
  const kitchen = await staffOf(kirana, 'kitchen');
  expect(await landingOf(browser, kitchen.email, kitchen.password)).toBe('/kitchen');
});

test('GTYP-07 restaurant parts are off for a grocery store; Grocery products is in the menu (neg)', async ({ page }) => {
  // Server: the restaurant parts answer 403 with the capability message.
  await expectRefused(await kirana.api.get('/api/tables'), 403, 'Tables is not in your plan. Ask your provider to switch it on.');
  await expectRefused(await kirana.api.get('/api/reservations/'), 403, 'Reservations is not in your plan. Ask your provider to switch it on.');
  const caps: string[] = (await ok(await kirana.api.get('/api/me/capabilities'))).capabilities;
  expect(caps).toContain('retail');
  for (const off of ['tables', 'kitchen-screen', 'tokens', 'reservations']) expect(caps).not.toContain(off);

  await signIn(page, kirana.email, OWNER_PASSWORD);
  await expect(page).toHaveURL(/\/retail\/billing$/);
  const entries = await menuEntries(page);
  expect(entries).toContain('Grocery products');
  for (const off of ['Table view', 'Tables', 'Kitchen', 'Token screen', 'Reservations']) expect(entries).not.toContain(off);

  // Typed addresses show "not in your plan" instead of the page.
  for (const path of ['/tables', '/admin/tables', '/kitchen', '/tokens', '/reservations']) {
    await page.goto(path);
    await expect(page.getByText(OFF), path).toBeVisible();
  }
});

test('GTYP-08 a new grocery business gets the counter settings preset', async () => {
  const s = await ok(await kirana.api.get('/api/admin/settings'));
  expect(s.dineInEnabled).toBe(false);
  expect(s.takeawayEnabled).toBe(true);
  expect(s.simpleCounter).toBe(true);
  expect(s.kitchenScreenEnabled).toBe(false);
  expect(s.takeawayNeedsName).toBe(false);
  // Other settings keep their defaults.
  expect(s.maxItemQuantity).toBe(99);
  expect(s.businessDayStartHour).toBe(4);
});

test('GTYP-09 pay later (Dues) and advance orders start off for a grocery store (neg)', { tag: '@grocery-smoke' }, async ({ page }) => {
  const caps: string[] = (await ok(await kirana.api.get('/api/me/capabilities'))).capabilities;
  expect(caps).not.toContain('due');
  expect(caps).not.toContain('advance-orders');
  await expectRefused(await kirana.api.get('/api/dues/settings'), 403, 'is not in your plan');
  await expectRefused(await kirana.api.get('/api/advance-orders/settings'), 403, 'Advance orders is not in your plan');

  await signIn(page, kirana.email, OWNER_PASSWORD);
  await expect(page).toHaveURL(/\/retail\/billing$/);
  expect(await menuEntries(page)).not.toContain('Dues');
  await page.goto('/dues');
  await expect(page.getByText(OFF)).toBeVisible();
  // Orders page: no Orders / Advance orders switch.
  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Advance orders', exact: true })).toHaveCount(0);
});

test('GTYP-10 no outlet type turns on pay later or advance orders', { tag: '@grocery-smoke' }, async () => {
  test.setTimeout(120_000);
  for (const type of ['restaurant', 'cafe', 'dairy', 'fruit-veg-shop', 'grocery']) {
    const biz = await newBusiness(`GE2E Typ ${type}`, { type });
    const caps: string[] = (await ok(await biz.api.get('/api/me/capabilities'))).capabilities;
    expect(caps, type).not.toContain('due');
    expect(caps, type).not.toContain('advance-orders');
    await expectRefused(await biz.api.get('/api/dues/settings'), 403, 'is not in your plan');
    await expectRefused(await biz.api.get('/api/advance-orders/settings'), 403, 'Advance orders is not in your plan');
    await biz.api.dispose();
  }
});

test('GTYP-11 a grocery store is on the full plan: Rs 500 a month, Rs 5,000 a year', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await newBusiness('GE2E Typ Plan', { type: 'grocery' });
  const sub = await ok(await shop.api.get('/api/subscription'));
  expect(sub.tier).toBe('full');
  expect(sub.regularMonthly).toBe(500);
  expect(sub.regularYearly).toBe(5000);
  // A business the platform added has no launch offer: today's price is the regular price.
  expect(sub.launchOfferUntil ?? null).toBeNull();
  expect(sub.monthly).toBe(500);
  expect(sub.yearly).toBe(5000);

  // With a paid-up date the subscription page shows the tier.
  const platform = await platformApi();
  try {
    const paidUntil = new Date(Date.now() + 30 * 86400e3).toISOString().slice(0, 10);
    await ok(await platform.put(`/api/platform/tenants/${shop.id}/subscription`, { data: { plan: 'monthly', paidUntil, graceDays: null, autoSuspend: true, priceTier: null } }));
  } finally {
    await platform.dispose();
  }
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/admin/subscription');
  await expect(page.getByRole('heading', { name: 'Subscription and payment' })).toBeVisible();
  await expect(page.getByText('Price tier', { exact: true })).toBeVisible();
  await expect(page.getByText('Full restaurant', { exact: true })).toBeVisible();
  await expect(page.getByText('Shops and counters', { exact: true })).toHaveCount(0);
});

test('GTYP-12 a dairy stays on the shop plan, Rs 300 a month', async () => {
  const dairy = await newBusiness('GE2E Typ Dairy', { type: 'dairy' });
  const sub = await ok(await dairy.api.get('/api/subscription'));
  expect(sub.tier).toBe('shop');
  expect(sub.regularMonthly).toBe(300);
  expect(sub.monthly).toBe(300);
});

test('GTYP-13 platform owner sets one grocery shop to the shop price tier; the other keeps the full price', async ({ page }) => {
  test.setTimeout(120_000);
  const testKirana = await newBusiness('GE2E Typ Test Kirana', { type: 'grocery' });
  const otherKirana = await newBusiness('GE2E Typ Other Kirana', { type: 'grocery' });

  await signIn(page, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await page.goto('/platform');
  await page.getByLabel('Search businesses').fill(otherKirana.name);
  const row = page.getByRole('row').filter({ hasText: otherKirana.name });
  await row.getByRole('button', { name: 'More' }).click();
  await row.getByRole('button', { name: 'Subscription', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `Subscription settings for ${otherKirana.name}` });
  await dialog.getByLabel('Price tier').selectOption('shop');
  await dialog.getByRole('button', { name: 'Save subscription' }).click();
  await expect(page.getByText(`Subscription settings for ${otherKirana.name} saved.`).first()).toBeVisible();

  const other = await subscriptionOf(otherKirana.email);
  expect(other.tier).toBe('shop');
  expect(other.regularMonthly).toBe(300);
  expect(other.monthly).toBe(300);
  const kept = await subscriptionOf(testKirana.email);
  expect(kept.tier).toBe('full');
  expect(kept.regularMonthly).toBe(500);
  expect(kept.regularYearly).toBe(5000);
});

test('GTYP-14 the pricing page full plan names grocery stores, in English, Gujarati and Hindi', async ({ page }) => {
  const full = page.locator('section[aria-labelledby="tier-full"]');
  const shop = page.locator('section[aria-labelledby="tier-shop"]');
  await page.goto('/pricing');
  await expect(full.getByText(FULL_FOR, { exact: true })).toBeVisible();
  await expect(shop).toBeVisible();
  expect(await shop.innerText()).not.toMatch(/grocery|supermarket/i);

  for (const [lang, word] of [['gu', 'સુપરમાર્કેટ'], ['hi', 'सुपरमार्केट']] as const) {
    await page.evaluate((l) => localStorage.setItem('pos.lang', l), lang);
    await page.reload();
    await expect(full).toContainText(word);
    await expect(shop).toBeVisible();
    expect(await shop.innerText(), lang).not.toContain(word);
  }
});

test('GTYP-15 self-signup cannot make a grocery store (neg)', async ({ page }) => {
  // The sign-up form has no outlet type to choose.
  await page.goto('/signup');
  await expect(page.getByLabel('Business name')).toBeVisible();
  await expect(page.getByLabel(/outlet type/i)).toHaveCount(0);
  await expect(page.getByText(GROCERY)).toHaveCount(0);

  // API: an outletType sent with the sign-up is ignored; the new business is a restaurant.
  const id = uid();
  const email = `ge2e-typ-signup-${id}@e2e.local`;
  const anon = await request.newContext({ baseURL: BASE_URL });
  try {
    await ok(await anon.post('/api/signup', {
      data: { restaurantName: `GE2E Typ Signup ${id}`, ownerName: 'Kiran Patel', ownerEmail: email, ownerPhone: '9825012345', ownerPassword: OWNER_PASSWORD, outletType: 'grocery' },
    }));
  } finally {
    await anon.dispose();
  }
  const owner = await apiAs(email, OWNER_PASSWORD);
  try {
    expect((await ok(await owner.get('/api/admin/settings/outlet-type'))).outletType).toBe('restaurant');
    const caps: string[] = (await ok(await owner.get('/api/me/capabilities'))).capabilities;
    expect(caps).not.toContain('retail');
    await expectRefused(await owner.get('/api/retail/products'), 403);
  } finally {
    await owner.dispose();
  }
});

test('GTYP-16 first bill: scan Salt 1 kg, cash 50, give back ₹25.00, no card option', async ({ page }) => {
  const shop = await groceryShop('GE2E Typ', { products: ['salt'] });
  await signIn(page, shop.email, OWNER_PASSWORD);
  await expect(page).toHaveURL(/\/retail\/billing$/);
  await expect(scanBox(page)).toBeVisible();

  await scan(page, '8901000000019');
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('1');
  await expect(total(page)).toHaveText(rs(25));

  await page.getByRole('button', { name: 'Take payment' }).click();
  const pay = page.getByRole('dialog', { name: `Take ${rs(25)}` });
  await expect(pay.getByLabel('Cash', { exact: true })).toBeVisible();
  await expect(pay.getByLabel('UPI', { exact: true })).toBeVisible();
  await expect(pay.getByText(/\bcard\b/i)).toHaveCount(0);
  await pay.getByLabel('Cash', { exact: true }).fill('50');
  await expect(page.getByTestId('retail-pay-check')).toHaveText(`Give back ${rs(25)}`);
  await pay.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByTestId('retail-receipt')).toContainText('Salt 1 kg', { timeout: 10_000 });
});

test('GTYP-17 when the features fail to load the app opens the POS; once they load, the grocery counter (neg)', async ({ page }) => {
  await page.route((url) => url.pathname === '/api/me/capabilities', (route) => route.abort());
  await signIn(page, kirana.email, OWNER_PASSWORD);
  await expect(page).toHaveURL(/\/pos$/);

  await page.unrouteAll();
  await page.context().clearCookies();
  await signIn(page, kirana.email, OWNER_PASSWORD);
  await expect(page).toHaveURL(/\/retail\/billing$/);
});

test('GTYP-18 another grocery business also opens the counter but sees none of Test Kirana\'s products or bills', async ({ page }) => {
  test.setTimeout(120_000);
  const testKirana = await groceryShop('GE2E Typ Test Kirana', { products: ['salt', 'butter'] });
  const bill = await sell(testKirana.api, [[testKirana.p.salt, 1]]);
  const other = await groceryShop('GE2E Typ Other Kirana', { products: [] });
  const own = await addProduct(other.api, { name: `Other Tea ${uid()}`, barcodes: [SPARE[0]], mrp: 120, sellingPrice: 110, gstRate: 5, hsn: '0902', unit: 'pack' });

  // API: only its own product, and Test Kirana's bill is not found.
  const products: Array<{ id: number; name: string }> = await ok(await other.api.get('/api/retail/products?all=true'));
  expect(products.map((p) => p.id)).toEqual([own.id]);
  expect((await other.api.get(`/api/retail/sales/${bill.id}`)).status()).toBe(404);
  expect((await other.api.get(`/api/retail/products/${testKirana.p.salt.id}`)).status()).toBe(404);

  // Screen: the counter opens; Test Kirana's salt barcode finds nothing here, its own product scans.
  await signIn(page, other.email, OWNER_PASSWORD);
  await expect(page).toHaveURL(/\/retail\/billing$/);
  await scan(page, '8901000000019');
  await expect(page.getByText('Nothing found for 8901000000019.')).toBeVisible();
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveCount(0);
  await scan(page, SPARE[0]);
  await expect(qtyOf(page, own.name)).toHaveValue('1');
});
