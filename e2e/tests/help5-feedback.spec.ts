import { expect, test } from '@playwright/test';
import { newBusiness } from './support/biz';
import { OWNER_PASSWORD, pageAs } from './support/pos';

// HELP5 (25 Dec 2026): feedback goes out only after Yes, once, with the exact words. POST /api/feedback is played here.
test('HELP5 a problem is sent once and only after Yes, and signs stay text', async ({ browser }) => {
  test.setTimeout(120_000);
  const biz = await newBusiness('E2E Help Feedback', { type: 'restaurant' });
  const page = await pageAs(browser, biz.email, OWNER_PASSWORD);
  const sent: unknown[] = [];
  let says = { id: 31, sent: true };
  await page.route('**/api/feedback', async (route) => {
    sent.push(route.request().postDataJSON());
    await new Promise((done) => setTimeout(done, 300));
    await route.fulfill({ json: says });
  });
  await page.goto('/orders');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Alt+h');
  const box = page.getByRole('combobox', { name: 'Ask a question about the software' });
  await expect(page.getByRole('option').first()).toBeVisible();
  const card = page.getByRole('article', { name: 'Send this to AllInOne POS?' });
  const words = page.getByRole('textbox', { name: 'Your words' });

  // Enter opens the card, and Enter on the card is "No".
  await box.fill('problem: <b>total</b> is too small');
  await box.press('Enter');
  await expect(card).toBeVisible();
  await expect(words).toHaveValue('<b>total</b> is too small');
  await expect(page.getByRole('radio', { name: 'Problem' })).toBeChecked();
  await page.keyboard.press('Enter');
  await expect(card).toBeHidden();
  expect(sent).toEqual([]);

  // Two quick presses are one message.
  await box.press('Enter');
  await page.getByRole('button', { name: 'Yes, send' }).dblclick();
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
  await expect(page.getByText('Number 31')).toBeVisible();
  await expect(page.getByText('<b>total</b> is too small')).toBeVisible();
  expect(sent).toEqual([{ kind: 'problem', text: '<b>total</b> is too small', page: '/orders' }]);

  // A question without an answer goes the same way; a shop PC without internet keeps it.
  says = { id: 32, sent: false };
  await page.getByRole('button', { name: 'Back to the questions' }).click();
  await box.fill('cricket score');
  await page.getByRole('button', { name: 'Send this to AllInOne POS' }).click();
  await expect(words).toHaveValue('cricket score');
  await page.getByRole('button', { name: 'Yes, send' }).click();
  await expect(page.getByText('Kept on this PC. It goes out by itself when there is internet.')).toBeVisible();
  expect(sent).toHaveLength(2);

  // Neg: an ordinary question and a wish are no feedback.
  await page.getByRole('button', { name: 'Back to the questions' }).click();
  for (const text of ['how do I report a problem', 'please cancel order 45']) {
    await box.fill(text);
    await expect(page.getByRole('option').first()).toBeVisible();
    await expect(page.getByRole('option', { name: /^Send to AllInOne POS/ })).toHaveCount(0);
  }
  await page.context().close();
});
