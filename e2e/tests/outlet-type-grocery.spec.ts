import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, ok, platformApi, signIn, uid } from './support/pos';

// RTL06 (Mahesh, 15 Dec 2026): the platform adds a grocery store or supermarket. Grocery billing is on, the restaurant
// parts and pay later stay off, the price is the full plan (Rs 500 a month), and the owner bills a scanned packet.
test('RTL06 grocery outlet type: grocery billing on, restaurant parts off, full price, scan and pay', async ({ page }) => {
  const id = uid();
  const ownerEmail = `rtl06-grocery-${id}@e2e.local`;
  const platform = await platformApi();
  try {
    const created = await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: `RTL06 Supermarket ${id}`,
        outletName: 'Main',
        ownerName: 'RTL06 Owner',
        ownerEmail,
        ownerPassword: OWNER_PASSWORD,
        outletType: 'grocery',
      },
    }));
    expect(created.outletType).toBe('grocery');
  } finally {
    await platform.dispose();
  }

  await signIn(page, ownerEmail, OWNER_PASSWORD);
  // A grocery store opens the grocery counter after sign-in, not the restaurant POS.
  await expect(page).toHaveURL(/\/retail\/billing$/, { timeout: 5000 });

  const caps = new Set<string>((await ok(await page.request.get('/api/me/capabilities'))).capabilities);
  expect(caps.has('retail')).toBe(true);
  for (const off of ['tables', 'kitchen-screen', 'tokens', 'reservations', 'due', 'advance-orders']) {
    expect(caps.has(off), `expected ${off} off for a grocery store`).toBe(false);
  }
  const subscription = await ok(await page.request.get('/api/subscription'));
  expect(subscription.tier).toBe('full');
  expect(subscription.regularMonthly).toBe(500);
  expect(subscription.regularYearly).toBe(5000);
  const dues = await page.request.get('/api/dues/settings');
  expect(dues.status()).toBe(403);

  const barcode = `E2E-G${id}`.toUpperCase();
  const salt = `Rtl06 Salt ${id}`;
  await ok(await page.request.post('/api/retail/products', { data: { name: salt, gstRate: 0, mrp: 28, sellingPrice: 27, unit: 'pack', barcodes: [barcode] } }));

  await page.goto('/retail/billing');
  const box = page.getByLabel('Scan barcode or type code or name');
  await expect(box).toBeVisible({ timeout: 5000 });
  await box.fill(barcode);
  await box.press('Enter');
  await expect(page.getByLabel(`Quantity of ${salt}`)).toHaveValue('1');
  await expect(page.getByTestId('retail-total')).toHaveText('₹27.00');
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByLabel('Cash').fill('50');
  await expect(page.getByTestId('retail-pay-check')).toHaveText('Give back ₹23.00');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByTestId('retail-receipt')).toContainText(salt, { timeout: 5000 });
});
