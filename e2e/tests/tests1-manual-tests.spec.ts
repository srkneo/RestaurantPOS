import { expect, test } from '@playwright/test';
import { newBusiness } from './support/biz';
import { OWNER_PASSWORD, PLATFORM_EMAIL, PLATFORM_PASSWORD, pageAs, platformApi } from './support/pos';

// TESTS1 (owner, 26 Dec 2026): a test done on the phone stands on the PC at once.
test('TESTS1 a manual test done on a phone is seen on the PC, with its note', async ({ browser }) => {
  const pc = await pageAs(browser, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await pc.goto('/platform/tests');
  await pc.getByLabel('Version').selectOption('3.2.3');
  await pc.getByLabel('Show').selectOption('');
  const onPc = pc.getByRole('article', { name: '323-06-01 Not ready yet' });
  await pc.getByText('Ticket ready by mistake (KBACK1)').click();
  await expect(onPc).toBeVisible();

  const phone = await pageAs(browser, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await phone.setViewportSize({ width: 390, height: 780 });
  await phone.goto('/platform/tests');
  await phone.getByLabel('Version').selectOption('3.2.3');
  await phone.getByLabel('Show').selectOption('');
  await phone.getByLabel('Search').fill('323-06-01');
  const onPhone = phone.getByRole('article', { name: '323-06-01 Not ready yet' });
  const note = `seen at ${Date.now()}`;
  await onPhone.getByLabel('Note: what did you see?').fill(note);
  await onPhone.getByRole('button', { name: 'Fail' }).click();
  await expect(onPhone.getByRole('button', { name: 'Fail' })).toHaveAttribute('aria-pressed', 'true');
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);

  await pc.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(onPc.getByRole('button', { name: 'Fail' })).toHaveAttribute('aria-pressed', 'true');
  await expect(onPc.getByLabel('Note: what did you see?')).toHaveValue(note);
  await phone.context().close();
  await pc.context().close();

  // Put back, so that the next run starts clean. Neg: the owner of a shop does not get in.
  const platform = await platformApi();
  expect((await platform.put('/api/platform/tests/323-06-01', { data: { result: '', note: '' } })).ok()).toBe(true);
  await platform.dispose();
  const biz = await newBusiness('E2E Tests Page', { type: 'cafe' });
  expect((await biz.api.get('/api/platform/tests')).status()).toBe(403);
  const shop = await pageAs(browser, biz.email, OWNER_PASSWORD);
  await shop.goto('/platform/tests');
  await expect(shop.getByText('You do not have access to this page.')).toBeVisible();
  await shop.context().close();
});
