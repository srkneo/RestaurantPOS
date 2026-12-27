import { expect, test } from '@playwright/test';
import { newBusiness } from './support/biz';
import { OWNER_PASSWORD, pageAs } from './support/pos';

// HELP2 (24 Dec 2026): the AI helper picks one of our answers. No model runs here: the browser gets the answer of the server played.
test('HELP2 the helper is off by itself, and picks, asks back or finds none when it is on', async ({ browser }) => {
  test.setTimeout(120_000);
  const biz = await newBusiness('E2E Help AI', { type: 'restaurant' });
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  expect((await (await page.request.get('/api/help/ai')).json()).on).toBe(false);

  let says: object = { state: 'found', id: 'kot-not-printing' };
  await page.route('**/api/help/ai', (route) => route.fulfill({ json: route.request().method() === 'POST' ? says : { on: true, titles: 20 } }));
  await page.goto('/orders');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Alt+h');
  const box = page.getByRole('combobox', { name: 'Ask a question about the software' });
  await expect(page.getByRole('option').first()).toBeVisible();

  await box.fill('chef gets no paper from the machine');
  await expect(page.getByRole('button', { name: 'Find the answer' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('article').getByRole('heading')).toHaveText('The KOT does not print in the kitchen. Why?');
  await expect(page.getByText('The AI helper chose this answer.')).toBeVisible();

  says = { state: 'found', id: 'ask-print' };
  await box.fill('kitchen printer bill nathi chaltu');
  await page.getByRole('button', { name: 'Find the answer' }).click();
  await page.getByRole('group', { name: 'What does not print?' }).getByRole('button', { name: 'The bill' }).click();
  await expect(page.getByRole('article').getByRole('heading')).toHaveText('The bill does not print. What do I check?');

  // Neg: something else, and an answer that is not in the list.
  says = { state: 'none' };
  await box.fill('bill printer makes the shop smell of coffee');
  await page.getByRole('button', { name: 'Find the answer' }).click();
  await expect(page.getByText('I have no answer to this yet.')).toBeVisible();
  says = { state: 'found', id: 'delete-everything' };
  await box.fill('bill printer makes the shop smell of tea');
  await page.getByRole('button', { name: 'Find the answer' }).click();
  await expect(page.getByRole('option').first()).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await page.context().close();
});
