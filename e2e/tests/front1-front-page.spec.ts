import { test, expect } from '@playwright/test';
import { pageAs } from './support/pos';

// FRONT1: signed-out visitors on cloud see the public landing page at /, while signed-in users go to their workspace.
test('FRONT1 signed-out visitors see the front page, can step the slideshow, and navigate to /login', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'One POS for every counter.' })).toBeVisible({ timeout: 10_000 });

  const slideImg = page.getByRole('img', { name: 'Billing in a few taps' });
  await expect(slideImg).toBeVisible();
  const box = await slideImg.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Next screen' }).click();
  await expect(page.getByRole('img', { name: 'Sell by kg or litre' })).toBeVisible();
  await expect(page.getByText('250 g, 500 g, 1 kg - or type any amount.')).toBeVisible();

  await page.getByRole('banner').getByRole('link', { name: 'Login' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('FRONT1 negative: signed in as owner, / goes to the POS instead of the front page', async ({ browser }) => {
  const page = await pageAs(browser);
  await page.goto('/');
  await expect(page).toHaveURL(/\/pos/);
  await expect(page.getByLabel('Search menu')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'One POS for every counter.' })).toHaveCount(0);
});

test('FRONT1 phone viewport 390x844: Login link is visible without horizontal scrolling', async ({ browser }) => {
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.goto('/');
  await expect(phone.getByRole('heading', { level: 1, name: 'One POS for every counter.' })).toBeVisible({ timeout: 10_000 });

  const loginLink = phone.getByRole('banner').getByRole('link', { name: 'Login' });
  await expect(loginLink).toBeVisible();
  const box = await loginLink.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);

  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await phone.close();
});

// FRONT2 (24 Dec 2026): grocery stores see their own screens and their own part of the page; every picture loads.
for (const [name, viewport] of [['laptop', { width: 1366, height: 657 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`FRONT2 grocery screens and the grocery part on a ${name}`, async ({ browser }) => {
    const page = await browser.newPage({ viewport });
    await page.goto('/');
    await page.getByRole('button', { name: 'Grocery and supermarket' }).click();
    for (const title of ['Scan and bill', 'Find goods as you type', 'Paid, printed, sent', 'Stock that counts itself', 'Khata for regular customers']) {
      await page.getByRole('button', { name: `Show ${title}` }).click();
      const picture = page.getByRole('img', { name: title });
      await expect(picture).toBeVisible();
      await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth), { message: title }).toBeGreaterThan(600);
    }
    if (name === 'laptop') {
      await page.getByRole('link', { name: 'Grocery', exact: true }).click();
      await expect(page).toHaveURL(/#grocery$/);
    }
    const part = page.getByRole('region', { name: 'For grocery stores and supermarkets' });
    await expect(part.getByRole('heading', { name: 'Khata' })).toBeVisible();
    await expect(page.getByText('Supermarket', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    await page.close();
  });
}
