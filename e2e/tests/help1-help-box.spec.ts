import { expect, test, type Page } from '@playwright/test';
import { newBusiness } from './support/biz';
import { OWNER_PASSWORD, pageAs } from './support/pos';

// HELP1 (24 Dec 2026): ask, read the answer, open its page, and the same without internet after Help was opened once.
const ask = async (page: Page, question: string) => {
  await page.keyboard.press('Alt+h');
  const box = page.getByRole('combobox', { name: 'Ask a question about the software' });
  await expect(box).toBeFocused();
  // The answers are loaded: the questions of the page, or the answer that was open before.
  await expect(page.getByRole('option').or(page.getByRole('article')).first()).toBeVisible();
  await box.fill(question);
};

test('HELP1 a question gets its answer, opens the page, and works without internet', async ({ browser }) => {
  test.setTimeout(120_000);
  const biz = await newBusiness('E2E Help Cafe', { type: 'cafe' });
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.goto('/orders');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await ask(page, 'chai no bhav badalvo');
  await expect(page.getByRole('option').first()).toHaveText('How do I change the price of a dish?');
  await page.keyboard.press('Enter');
  const answer = page.getByRole('article');
  await expect(answer.getByRole('listitem').last()).toContainText('You see:');
  await answer.getByRole('button', { name: 'Open Menu', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/menu$/);
  await expect(page.getByRole('dialog', { name: 'Help' })).toHaveCount(0);

  // Nothing about cricket (neg), and the key of the page behind is not pressed.
  await ask(page, 'cricket score');
  await expect(page.getByText('I have no answer to this yet.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Help' })).toHaveCount(0);

  await page.context().setOffline(true);
  await ask(page, 'bill nathi chhapatu');
  await expect(page.getByRole('option').first()).toHaveText('The bill does not print. What do I check?');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('article').getByRole('listitem').first()).toBeVisible();
  await page.context().setOffline(false);
  await page.context().close();
});

test('HELP1 Help fills a phone and covers nothing when it is closed', async ({ browser }) => {
  const biz = await newBusiness('E2E Help Phone', { type: 'restaurant' });
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/help');
  await page.getByRole('button', { name: 'Ask a question about the software', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Help' });
  await expect(panel).toBeVisible();
  const size = await panel.boundingBox();
  expect(size?.x).toBe(0);
  expect(size?.width).toBe(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Ask a question about the software', exact: true })).toBeFocused();
});
