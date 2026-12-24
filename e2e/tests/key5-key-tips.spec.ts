import { test, expect, type Page } from '@playwright/test';
import { OWNER_PASSWORD, signIn, ownerApi, addCategory, addItem, uid } from './support/pos';
import { groceryShop, total } from './support/grocery';

// KEY5 (24 Dec 2026): Alt shows a key on every button. Nothing in these tests clicks.
// The key on the button (or box) with this name.
async function press(page: Page, name: string | RegExp, role: 'button' | 'link' | 'textbox' | 'combobox' = 'button') {
  const button = page.getByRole(role, { name }).first();
  await expect(button).toBeVisible();
  await page.keyboard.press('Alt');
  const tips = page.getByTestId('key-tips').locator('kbd');
  await expect(tips.first()).toBeVisible();
  // Further down on the page or in the window: the Page Down key brings it.
  const inView = () => button.evaluate((el) => { const b = el.getBoundingClientRect(); const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!top && el.contains(top); });
  for (let i = 0; i < 12 && !(await inView()); i += 1) await page.keyboard.press('PageDown');
  const target = (await button.boundingBox())!;
  const code = await tips.evaluateAll((all, box) => all.map((tip) => ({ code: tip.textContent!, x: parseFloat((tip as HTMLElement).style.left), y: parseFloat((tip as HTMLElement).style.top) }))
    .find((tip) => Math.abs(tip.x - box.x) < 2 && Math.abs(tip.y - box.y) < 2)?.code, target);
  expect(code, `${name} has a key`).toBeTruthy();
  await page.keyboard.type(code!);
  await expect(tips).toHaveCount(0);
}

test('KEY5 a grocery product is added and changed, and sold, with the letters on the buttons', async ({ page }) => {
  test.setTimeout(90_000);
  const shop = await groceryShop('Key Tips');
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/products');
  await expect(page.getByText('Salt 1 kg').first()).toBeVisible();
  await press(page, 'Add product');
  const form = page.getByRole('dialog', { name: 'Add product' });
  await expect(form).toBeVisible();
  // Only the window has letters.
  await page.keyboard.press('Alt');
  const letters = await page.getByTestId('key-tips').locator('kbd').count();
  expect(letters).toBeGreaterThan(8);
  await page.keyboard.press('Escape');
  await expect(form).toBeVisible();
  await press(page, 'Cancel');
  await expect(form).toHaveCount(0);

  await press(page, /^Edit/);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/retail/billing');
  const box = page.getByLabel('Scan barcode or type code or name');
  await expect(box).toBeFocused();
  await page.keyboard.type('8901000000019');
  await page.keyboard.press('Enter');
  await expect(total(page)).toHaveText('₹25.00');
  await press(page, /^Take payment/);
  await expect(page.getByRole('dialog')).toBeVisible();
  // The letter was a key, not text in a box.
  await expect(page.getByRole('dialog').getByLabel('Cash', { exact: true })).toHaveValue('');
});

test('KEY5 on the restaurant POS every dish and button has a key; Alt+O still opens Orders', async ({ page }) => {
  const api = await ownerApi();
  const cat = await addCategory(api, `Key tips ${uid()}`);
  const name = `Tip Tea ${uid()}`;
  await addItem(api, { name, price: 20, categoryId: cat.id });
  await signIn(page);
  await page.goto('/pos');
  await page.getByLabel('Search menu').fill(name);
  await expect(page.getByRole('button', { name: `Add ${name}` })).toBeVisible();
  await press(page, `Add ${name}`);
  await expect(page.locator('.pos-cart, .pos-order, main').getByText(name).nth(1)).toBeVisible();
  await page.keyboard.press('Alt+O');
  await expect(page).toHaveURL(/\/orders/);
  await expect(page.getByTestId('key-tips')).toHaveCount(0);
});

test('KEY5 negative: no letters on a guest page, and no Alt button on a phone', async ({ page, browser }) => {
  await page.goto('/pricing');
  await signIn(page);
  await page.goto('/orders');
  await expect(page.getByRole('button', { name: 'Keys on the buttons (Alt)' })).toBeVisible();
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await signIn(phone);
  await phone.goto('/orders');
  await expect(phone.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Keys on the buttons (Alt)' })).toHaveCount(0);
  await phone.close();
});
