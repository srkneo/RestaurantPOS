import { expect, test } from '@playwright/test';
import { category, dish, newBusiness } from './support/biz';
import { OWNER_PASSWORD, pageAs } from './support/pos';

// SHOPOFF1 (owner, 25 Dec 2026): a shop PC has its server on the PC. Windows says "offline" when only the internet is away.
test('SHOPOFF1 the browser says offline but the POS answers: no yellow bar, and the order is placed at once', async ({ browser }) => {
  const biz = await newBusiness('E2E Shop Offline', { type: 'restaurant' });
  await dish(biz.api, (await category(biz.api, 'Snacks')).id, 'Vada Pav', 30, { taxRate: 0 });
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }));
  const asked = page.waitForResponse('**/health');
  await page.goto('/pos');
  expect((await asked).status()).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.getByRole('button', { name: 'Takeaway' }).click();
  await page.getByLabel('Customer name').fill('Asha');
  await page.getByRole('button', { name: 'Add Vada Pav' }).click();
  await page.getByRole('button', { name: /^Place order/ }).click();
  await expect(page.getByText(/Order placed\. Token/)).toBeVisible();
  await expect(page.getByText('No connection to the server.')).toBeHidden();

  // Neg: the POS itself does not answer. The bar says so, the page Orders too, and both are right again by themselves.
  await page.route('**/health', (route) => route.abort());
  await page.route('**/api/orders*', (route) => route.abort());
  await page.goto('/orders');
  await expect(page.getByText('No connection to the server.')).toBeVisible();
  await expect(page.getByText('No connection, so this page cannot be shown now. Nothing is lost.')).toBeVisible();
  await page.unroute('**/health');
  await page.unroute('**/api/orders*');
  await expect(page.getByText('No connection to the server.')).toBeHidden({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Asha')).toBeVisible();
  await page.context().close();
});
