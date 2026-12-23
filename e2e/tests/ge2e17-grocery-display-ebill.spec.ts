import { test, expect, type Browser } from '@playwright/test';
import { ok, signIn } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, staffOf, scan, payOnScreen, type Shop } from './support/grocery';

// P6-03b (Mahesh, 15 Dec 2026): the customer screen and the e-bill at the grocery counter (GDSP-01 to GDSP-03).
// The counter opens /retail/display in a second window; it follows the bill, shows a UPI QR for the UPI part and thanks
// the customer. After payment the cashier can send the bill by WhatsApp or SMS from the counter's own phone.

type Staff = { email: string; password: string };
const SALT = '8901000000019';

async function saveUpi(shop: Shop, upiId: string | null) {
  const billing = await ok(await shop.api.get('/api/admin/billing-settings'));
  await ok(await shop.api.put('/api/admin/billing-settings', { data: { ...billing, upiId, upiName: upiId ? 'Display Kirana' : null } }));
}
async function counterOf(browser: Browser, staff: Staff) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, staff.email, staff.password);
  await page.goto('/retail/billing');
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeVisible({ timeout: 10_000 });
  return page;
}

test.describe('Grocery customer screen and e-bill', () => {
  test('GDSP-01 the customer screen follows the bill, shows the UPI QR and says thank you', async ({ browser }) => {
    const shop = await groceryShop('Display Kirana');
    const cashier = await staffOf(shop, 'cashier');
    await saveUpi(shop, 'displaykirana@okaxis');
    const page = await counterOf(browser, cashier);

    const [display] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Customer screen' }).click()]);
    await expect(display.getByText('Welcome')).toBeVisible({ timeout: 10_000 });
    await expect(display.locator('header.pos-header')).toHaveCount(0);

    await scan(page, SALT);
    await expect(display.getByTestId(`retail-display-line-${shop.p.salt.id}`)).toContainText('Salt 1 kg');
    await expect(display.getByTestId('retail-display-total')).toHaveText('₹25.00');
    await expect(display.getByText('You save ₹3.00 on MRP')).toBeVisible();

    await page.getByRole('button', { name: 'Take payment' }).click();
    await page.getByLabel('UPI', { exact: true }).fill('25');
    const qr = display.getByRole('img', { name: 'UPI QR code to pay ₹25.00' });
    await expect(qr).toBeVisible();
    await expect.poll(() => qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Save bill' }).click();
    await expect(page.getByTestId('retail-receipt')).toBeVisible({ timeout: 10_000 });
    await expect(display.getByText('Thank you!')).toBeVisible();
    await expect(display.getByTestId('retail-display-paid')).toContainText(/Paid ₹25\.00 · Bill INV\/\d{2}-\d{2}\/1/);
  });

  test('GDSP-02 a screen opened late catches up; all-cash shows no QR (negative)', async ({ browser }) => {
    const shop = await groceryShop('Display Late');
    const cashier = await staffOf(shop, 'cashier');
    await saveUpi(shop, 'displaylate@okaxis');
    const page = await counterOf(browser, cashier);
    await scan(page, SALT);
    await scan(page, SALT);
    const display = await page.context().newPage();
    await display.goto('/retail/display');
    await expect(display.getByTestId('retail-display-total')).toHaveText('₹50.00', { timeout: 10_000 });

    await page.getByRole('button', { name: 'Take payment' }).click();
    await page.getByLabel('Cash', { exact: true }).fill('100');
    await expect(display.getByText('Amount to pay')).toBeVisible();
    await expect(display.getByRole('img')).toHaveCount(0);
    await page.getByRole('button', { name: 'Save bill' }).click();
    await expect(display.getByTestId('retail-display-change')).toHaveText('Your change: ₹50.00');
  });

  test('GDSP-03 the UPI QR and the e-bill links, with their checks (negative)', async ({ browser }) => {
    const shop = await groceryShop('Ebill Kirana', { customers: true });
    const cashier = await staffOf(shop, 'cashier');
    const api = await apiAs(cashier.email, cashier.password);

    // No UPI ID: the store says so and there is no QR.
    expect((await ok(await api.get('/api/retail/store'))).upiReady).toBe(false);
    await expectRefused(await api.get('/api/retail/store/upi-qr.svg?amount=25'), 404, 'Add your UPI ID under Billing settings first.');
    await saveUpi(shop, 'ebillkirana@okaxis');
    expect((await ok(await api.get('/api/retail/store'))).upiReady).toBe(true);
    const svg = await api.get('/api/retail/store/upi-qr.svg?amount=25');
    expect(svg.headers()['content-type']).toContain('image/svg+xml');
    await expectRefused(await api.get('/api/retail/store/upi-qr.svg?amount=0'), 400, 'Send the amount to pay by UPI (more than ₹0, at most ₹10,00,000).');
    await expectRefused(await api.get('/api/retail/store/upi-qr.svg?amount=2.555'), 400, 'Use at most 2 decimals in the amount.');

    // E-bill after a cash bill: a bad number gives no link; a good one builds the WhatsApp and SMS messages.
    const page = await counterOf(browser, cashier);
    await scan(page, SALT);
    await payOnScreen(page, { cash: 25 });
    const phone = page.getByLabel('Customer mobile for the e-bill');
    await phone.fill('12345');
    await expect(page.getByTestId('retail-ebill').getByRole('alert')).toHaveText('Type a 10-digit mobile number.');
    await expect(page.getByRole('link', { name: 'Send on WhatsApp' })).toHaveCount(0);
    await phone.fill('+91 98250 11111');
    const href = await page.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href');
    expect(href).toMatch(/^https:\/\/wa\.me\/919825011111\?text=/);
    const text = decodeURIComponent(href!.split('?text=')[1]);
    expect(text).toContain('Salt 1 kg × 1 = ₹25.00');
    expect(text).toContain('Paid: Cash ₹25.00');
    expect(await page.getByRole('link', { name: 'Send by SMS' }).getAttribute('href')).toMatch(/^sms:\+919825011111\?body=/);

    // A khata bill fills in the customer's number.
    await page.getByRole('button', { name: 'Next customer' }).click();
    await scan(page, SALT);
    await page.getByRole('button', { name: 'Take payment' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Khata customer').selectOption({ label: 'Ramesh Patel (can take ₹2000.00)' });
    await dialog.getByLabel('On khata').fill('25');
    await dialog.getByRole('button', { name: 'Save bill' }).click();
    await expect(page.getByLabel('Customer mobile for the e-bill')).toHaveValue('9876500001', { timeout: 10_000 });
  });

  test('GDSP-05 the customer opens the bill behind the link without signing in; a changed link opens nothing (EBILL1)', async ({ browser }) => {
    const shop = await groceryShop('Link Kirana');
    const cashier = await staffOf(shop, 'cashier');
    const api = await apiAs(cashier.email, cashier.password);
    const bill = await ok(await api.post('/api/retail/sales', { data: { lines: [{ productId: shop.p.salt.id, quantity: 2 }], cash: 50 } }));
    const { token } = await ok(await api.get(`/api/retail/sales/${bill.id}/link`));

    const guest = await (await browser.newContext()).newPage();
    await guest.goto(`/bill/shop/${token}`);
    const receipt = guest.getByTestId('retail-receipt');
    await expect(receipt).toContainText('Salt 1 kg');
    await expect(receipt).toContainText(bill.billNo);
    await expect(guest.locator('header.pos-header')).toHaveCount(0);

    await guest.goto(`/bill/shop/${token.slice(0, -6)}AAAAAA`);
    await expect(guest.getByText('This bill link does not work any more.')).toBeVisible();
    await guest.context().close();
  });
});
