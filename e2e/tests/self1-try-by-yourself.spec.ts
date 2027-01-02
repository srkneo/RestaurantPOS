import { expect, test } from '@playwright/test';
import { signIn } from './support/pos';

const installers = ['restaurant', 'grocery'].flatMap((edition) => [false, true].map((shop) => ({
  edition, shop, sha256: 'a'.repeat(64), size: 270_000_000,
  url: `/app/windows/AllInOnePOS-${edition === 'grocery' ? 'Grocery' : 'Restaurant'}${shop ? '-ShopPC' : ''}-Setup-3.2.8.exe`,
})));

// SELF1 (25 Dec 2026): from the main page to the installer without help. The test server has no installers, so the list is played here.
test('SELF1 a visitor goes from the main page to the installer of the grocery edition', async ({ page }) => {
  await page.route('**/api/app/windows', (route) => route.fulfill({ json: { version: '3.2.8', installers } }));
  await page.goto('/');
  const ways = page.getByRole('region', { name: /^Two ways to use it/ });
  await expect(ways.getByRole('link', { name: 'Start on the web' })).toHaveAttribute('href', '/signup');
  await ways.getByRole('link', { name: 'Download for Windows' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Install on your PC' })).toBeVisible();
  await page.getByRole('button', { name: 'Grocery store, supermarket' }).click();
  await expect(page.getByRole('link', { name: /^Download \(/ })).toHaveAttribute('href', '/app/windows/AllInOnePOS-Grocery-ShopPC-Setup-3.2.8.exe');
  await page.getByText('Need help? We can see your screen and help from here').click();
  await expect(page.getByText(/We never ask for a password, a PIN or an OTP/)).toBeVisible();
});

test('SELF1 the main page and the download page fit on a phone; without installers no dead button', async ({ browser }) => {
  const phone = await browser.newPage({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  for (const path of ['/', '/download']) {
    await phone.goto(path);
    await expect(phone.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(1);
  }
  await expect(phone.getByTestId('download-soon')).toBeVisible();
  await expect(phone.getByRole('link', { name: /^Download \(/ })).toHaveCount(0);
  await phone.close();
});

// The E2E server is the website, so the answers of a shop PC are played here; the real ones are tested on the server.
test('SELF1 the owner of a shop PC starts the trial and pays a year', async ({ page }) => {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
  let status: Record<string, unknown> = { state: 'Missing', locked: true, required: true, customer: null, plan: null, leaseUntil: null, paidUntil: null, message: 'This PC has no licence yet. Open Admin → Licence and start the free trial.' };
  let waiting: unknown = null;
  await page.route((url) => url.pathname === '/api/licence/status', (route) => route.fulfill({ json: status }));
  await page.route('**/api/licence/start-trial', (route) => {
    status = { ...status, state: 'Active', locked: false, customer: 'Maruti Mart', plan: 'trial', leaseUntil: day(30), paidUntil: day(30), message: 'Licence active.' };
    return route.fulfill({ json: status });
  });
  await page.route('**/api/licence/buy', (route) => route.fulfill({ json: { amount: 5000, tier: 'full', paidUntil: day(30), upiReady: true, link: 'upi://pay', note: 'PC3 yearly', payee: 'Vyom Solutions',
    qr: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>', waiting } }));
  await page.route('**/api/licence/paid', (route) => {
    waiting = { plan: 'yearly', amount: 5000, claimedAt: day(0) };
    status = { ...status, plan: 'yearly', paidUntil: day(395) };
    return route.fulfill({ json: status });
  });
  await signIn(page);
  await page.goto('/admin/licence');
  await page.getByLabel('Mobile number').fill('9825012345');
  await page.getByRole('button', { name: 'Start 30-day free trial' }).click();
  await expect(page.getByText('Maruti Mart')).toBeVisible();
  await page.getByRole('button', { name: 'Buy 1 year' }).click();
  const qr = page.getByRole('img', { name: 'UPI QR code for ₹5,000' });
  // The page policy lets the picture through: it has a real size.
  await expect.poll(() => qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'I have paid ₹5,000' }).click();
  await page.getByRole('button', { name: 'Yes, I paid' }).click();
  await expect(page.getByText(/is being checked/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^I have paid/ })).toHaveCount(0);
});
