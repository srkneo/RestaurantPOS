import { test, expect } from '@playwright/test';
import { signIn, uid } from './support/pos';

// KDS1b: a screen opens /pair, the owner types its code under Staff, the screen ends on /kitchen as a kitchen device;
// negative: a wrong code is refused with the server message; after Sign out this screen the device session ends.
test('KDS1b: pair a kitchen screen with a code, then sign it out', async ({ browser }) => {
  test.setTimeout(180_000);
  const name = `Pair TV ${uid()}`;

  const screenCtx = await browser.newContext();
  const screenPage = await screenCtx.newPage();
  await screenPage.goto('/login');
  await screenPage.getByRole('link', { name: 'Use this screen as a kitchen screen' }).click();
  await expect(screenPage).toHaveURL(/\/pair$/);
  const codeEl = screenPage.getByTestId('pair-code');
  await expect(codeEl).toHaveText(/^\d{3} \d{3}$/);
  const code = (await codeEl.textContent())!.trim();

  const ownerCtx = await browser.newContext();
  const ownerPage = await ownerCtx.newPage();
  await signIn(ownerPage);
  await ownerPage.goto('/admin/staff');
  await ownerPage.getByRole('button', { name: 'Pair kitchen screen' }).click();
  const dialog = ownerPage.getByRole('dialog');

  // Negative: a wrong code shows the server message and pairs nothing.
  const digits = code.replace(' ', '');
  const wrong = String((Number(digits) + 1) % 1_000_000).padStart(6, '0');
  const isClaim = (r: { url(): string; request(): { method(): string } }) => r.url().endsWith('/api/staff/kitchen-pair') && r.request().method() === 'POST';
  await dialog.getByLabel('Code shown on the screen').fill(wrong);
  const [wrongRes] = await Promise.all([ownerPage.waitForResponse(isClaim), dialog.getByRole('button', { name: 'Pair', exact: true }).click()]);
  expect(wrongRes.status(), `wrong code answered: ${await wrongRes.text()}`).toBe(404);
  await expect(dialog.getByText('This code is wrong or expired. Look at the screen for the current code.')).toBeVisible();

  await dialog.getByLabel('Code shown on the screen').fill(code);
  await dialog.getByLabel('Screen name').fill(name);
  await expect(screenPage.getByTestId('pair-code')).toHaveText(code);
  const [okRes] = await Promise.all([ownerPage.waitForResponse(isClaim), dialog.getByRole('button', { name: 'Pair', exact: true }).click()]);
  expect(okRes.status(), `code ${code} answered: ${await okRes.text()}`).toBe(200);
  await expect(ownerPage.getByText('Kitchen screen paired. It shows the kitchen orders now.')).toBeVisible();

  await screenPage.waitForURL(/\/kitchen$/, { timeout: 20_000 });
  const me = await (await screenPage.request.get('/api/auth/me')).json();
  expect(me.roles).toEqual(['kitchen']);
  expect(me.isDevice).toBe(true);

  const row = ownerPage.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Sign out this screen' }).click();
  await ownerPage.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(ownerPage.getByText(`${name} is signed out.`)).toBeVisible();

  // The security stamp is checked about once a minute.
  await expect.poll(async () => (await screenPage.request.get('/api/auth/me')).status(), { timeout: 120_000, intervals: [5_000] }).toBe(401);

  await screenCtx.close();
  await ownerCtx.close();
});
