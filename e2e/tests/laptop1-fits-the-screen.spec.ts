import { expect, test, type Page } from '@playwright/test';
import { category, dish, newBusiness } from './support/biz';
import { groceryShop } from './support/grocery';
import { OWNER_PASSWORD, pageAs } from './support/pos';

// LAPTOP1 (owner, 25 Dec 2026): her 15 inch laptop shows about 1520 x 790 points. The menu took two rows, the order page had a scroll
// bar, and the forms were long and narrow.
const SIZES = [[1280, 640], [1366, 650], [1520, 790], [1920, 950]] as const;
const scrolls = (page: Page) => page.evaluate(() => [document.documentElement.scrollHeight - window.innerHeight, document.documentElement.scrollWidth - window.innerWidth]);

test('LAPTOP1 the menu is one row and the order page fits the window, in three languages', async ({ browser }) => {
  test.setTimeout(120_000);
  const biz = await newBusiness('E2E Laptop', { type: 'restaurant' });
  const cat = await category(biz.api, 'Mains');
  for (let i = 1; i <= 30; i += 1) await dish(biz.api, cat.id, `Dish number ${i}`, 100 + i, { taxRate: 0 });
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  for (const lang of ['हि', 'ગુ', 'EN']) {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.goto('/pos');
      await page.getByRole('button', { name: lang, exact: true }).click();
      await expect(page.locator('.pos-item').first()).toBeVisible();
      expect((await page.locator('.pos-header').boundingBox())?.height, `${lang} ${width}`).toBeLessThanOrEqual(66);
      expect(await scrolls(page), `${lang} ${width}`).toEqual([0, 0]);
      const place = await page.locator('.pos-place').boundingBox();
      expect((place?.y ?? 0) + (place?.height ?? 0)).toBeLessThanOrEqual(height);
    }
  }
  // The last dish of a long menu is reached inside the list.
  await page.getByRole('button', { name: 'Add Dish number 30' }).click();
  await expect(page.locator('.pos-order')).toContainText('Dish number 30');
  expect(await scrolls(page)).toEqual([0, 0]);
  // Sign out has lost its word on a laptop, not its name.
  await page.setViewportSize({ width: 1366, height: 650 });
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  // Neg: a phone keeps its own menu and one column.
  await page.setViewportSize({ width: 390, height: 780 });
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
  expect((await scrolls(page))[1]).toBe(0);
  await page.context().close();
});

test('LAPTOP1 set up your shop and start free trial use the sides of a PC, and one column on a phone', async ({ page }) => {
  await page.route('**/api/setup', (route) => route.fulfill({ json: { types: ['restaurant', 'cafe', 'bakery'] } }));
  await page.setViewportSize({ width: 1520, height: 790 });
  await page.goto('/setup');
  await expect(page.getByLabel('Business name')).toBeVisible();
  expect(await scrolls(page)).toEqual([0, 0]);
  const left = await page.getByLabel('Business name').boundingBox();
  const right = await page.getByLabel(/^Email/).boundingBox();
  expect(right!.x).toBeGreaterThan(left!.x + left!.width);
  await page.setViewportSize({ width: 390, height: 780 });
  const phone = await page.getByLabel(/^Email/).boundingBox();
  expect(phone!.x).toBeCloseTo((await page.getByLabel('Business name').boundingBox())!.x, 0);
  expect((await scrolls(page))[1]).toBe(0);

  await page.setViewportSize({ width: 1520, height: 790 });
  await page.goto('/signup');
  await expect(page.getByRole('button', { name: 'Start free trial' })).toBeInViewport({ ratio: 1 });
});

test('LAPTOP1 the licence page puts its cards beside each other, and Backups has its margin', async ({ browser }) => {
  const biz = await newBusiness('E2E Laptop Licence', { type: 'restaurant' });
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.route('**/api/licence/status', (route) => route.fulfill({ json: { required: true, state: 'Active', locked: false, customer: 'Vyom', plan: 'trial', paidUntil: '2027-01-24T00:00:00Z', leaseUntil: '2027-01-24T00:00:00Z', message: 'Licence active.' } }));
  await page.route('**/api/licence/updates', (route) => route.fulfill({ json: { available: false } }));
  await page.route('**/api/licence/backups', (route) => route.fulfill({ json: { available: true, backupAt: null, lastCopiedAt: null, warning: false, requested: false } }));
  await page.setViewportSize({ width: 1520, height: 790 });
  await page.goto('/admin/licence');
  const title = page.getByRole('heading', { name: 'Backups' });
  const card = page.locator('.pos-card', { has: title });
  await expect(title).toBeVisible();
  expect((await title.boundingBox())!.x - (await card.boundingBox())!.x).toBeGreaterThan(12);
  expect((await card.boundingBox())!.x).toBeGreaterThan((await page.getByLabel('Licence key').boundingBox())!.x + 200);
  expect((await scrolls(page))[1]).toBe(0);
  await page.context().close();
});

// GROLAP1 (owner, 26 Dec 2026: "did you do the same check for grocery"): the grocery menu is longer in English than the one of a restaurant.
test('GROLAP1 a grocery shop fits a laptop: one row of menu, no scroll bar at the counter, the product list begins high', async ({ browser }) => {
  test.setTimeout(120_000);
  const shop = await groceryShop('E2E Laptop Grocery Store');
  const page = await pageAs(browser, shop.email, OWNER_PASSWORD);
  for (const lang of ['हि', 'ગુ', 'EN']) {
    for (const [width, height] of [...SIZES, [1600, 860]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/retail/billing');
      await page.getByRole('button', { name: lang, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect((await page.locator('.pos-header').boundingBox())?.height, `${lang} ${width}`).toBeLessThanOrEqual(66);
      expect(await scrolls(page), `${lang} ${width}`).toEqual([0, 0]);
    }
  }
  await page.setViewportSize({ width: 1520, height: 730 });
  await page.goto('/retail/products');
  const boxes = ['retail-scale-settings', 'retail-starter', 'retail-import'].map((id) => page.getByTestId(id));
  await expect(boxes[0]).toBeVisible();
  const tops = await Promise.all(boxes.map(async (b) => (await b.boundingBox())!.y));
  expect(new Set(tops).size).toBe(1);
  expect((await page.locator('table').first().boundingBox())!.y).toBeLessThan(340);
  // An open box has the whole width; on a phone they stand below each other.
  const narrow = (await boxes[1].boundingBox())!.width;
  await boxes[1].locator('summary').click();
  await expect.poll(async () => (await boxes[1].boundingBox())!.width).toBeGreaterThan(narrow * 2);
  await page.setViewportSize({ width: 390, height: 780 });
  expect((await boxes[1].boundingBox())!.y).toBeGreaterThan((await boxes[0].boundingBox())!.y);
  expect((await scrolls(page))[1]).toBe(0);
  await page.context().close();
});
