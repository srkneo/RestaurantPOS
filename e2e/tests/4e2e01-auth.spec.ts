import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, STAFF_PASSWORD, addStaff, ok, ownerApi, pageAs, platformApi, signIn, uid } from './support/pos';
import { apiAs, errorOf, expectRefused, newBusiness, totp } from './support/biz';

// 4E2E01: manual test plan section 1 (AUTH-05, 06, 09, 10, 11, 12, 13, 15, 16, 17).
// 2-step sign-in and password changes use a fresh business, so the shared owner account never changes.

let owner: APIRequestContext;
test.beforeAll(async () => { owner = await ownerApi(); });
test.afterAll(async () => { await owner.dispose(); });

const anonymous = () => request.newContext({ baseURL: BASE_URL });

test('AUTH-05 platform unlocks a locked owner and the activity log shows it', async () => {
  const biz = await newBusiness('E2E Auth Lock');
  const anon = await anonymous();
  for (let i = 0; i < 5; i++) await anon.post('/api/auth/login', { data: { email: biz.email, password: 'Wrong#pass1' } });
  const locked = await anon.post('/api/auth/login', { data: { email: biz.email, password: OWNER_PASSWORD } });
  expect(locked.status()).toBe(423);
  expect(await errorOf(locked)).toContain('Too many wrong tries.');

  const platform = await platformApi();
  await ok(await platform.post(`/api/platform/tenants/${biz.id}/owner/unlock`));
  expect((await anon.post('/api/auth/login', { data: { email: biz.email, password: OWNER_PASSWORD } })).status()).toBe(200);
  const audit = await ok(await platform.get(`/api/platform/tenants/${biz.id}/audit`));
  expect(audit.some((row: { action: string }) => row.action === 'Sign-in unlocked')).toBe(true);
  await platform.dispose();
  await anon.dispose();
});

test('AUTH-06 a switched off staff member and a switched off business cannot sign in', async ({ page }) => {
  const staff = await addStaff(owner, 'cashier', `E2E Auth Off ${uid()}`);
  await ok(await owner.put(`/api/staff/${staff.id}`, { data: { displayName: 'E2E Auth Off', role: 'cashier', isActive: false } }));
  await page.goto('/login');
  await page.getByLabel('Email').fill(staff.email);
  await page.getByLabel('Password').fill(STAFF_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('This account is switched off. Ask the owner.')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  const biz = await newBusiness('E2E Auth Biz Off');
  const platform = await platformApi();
  await ok(await platform.post(`/api/platform/tenants/${biz.id}/disable`));
  const anon = await anonymous();
  const refused = await anon.post('/api/auth/login', { data: { email: biz.email, password: OWNER_PASSWORD } });
  expect(refused.ok()).toBe(false);
  expect(await errorOf(refused)).toContain('This business is switched off. Call support');
  await page.getByLabel('Email').fill(biz.email);
  await page.getByLabel('Password').fill(OWNER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/This business is switched off\. Call support/)).toBeVisible();
  await ok(await platform.post(`/api/platform/tenants/${biz.id}/enable`));
  expect((await anon.post('/api/auth/login', { data: { email: biz.email, password: OWNER_PASSWORD } })).status()).toBe(200);
  await platform.dispose();
  await anon.dispose();
});

test('AUTH-09 AUTH-10 AUTH-11 authenticator sign-in, a backup code works once, a wrong code is refused', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const biz = await newBusiness('E2E Auth App');
  await signIn(page, biz.email, OWNER_PASSWORD);
  await page.goto('/account/security');
  await expect(page.getByRole('heading', { name: 'Authenticator app (2-step sign-in)' })).toBeVisible();
  const setup = page.waitForResponse((r) => r.url().endsWith('/api/auth/2fa/setup') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Turn on' }).click();
  const { key, uri } = await (await setup).json();
  expect(uri).toContain('issuer=AllInOne%20POS');
  const enabled = page.waitForResponse((r) => r.url().endsWith('/api/auth/2fa/enable'));
  await page.getByLabel('6-digit code (or a backup code)').fill(totp(key));
  await page.getByRole('button', { name: 'Confirm and turn on' }).click();
  const enableRes = await enabled;
  expect(enableRes.status()).toBe(200);
  const codes: string[] = (await enableRes.json()).recoveryCodes;
  expect(codes).toHaveLength(10);
  await expect(page.getByText('2-step sign-in is on.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('On. Backup codes left: 10')).toBeVisible();

  // AUTH-09: password, then the app's code on the code page.
  const other = await (await browser.newContext()).newPage();
  await other.goto('/login');
  await other.getByLabel('Email').fill(biz.email);
  await other.getByLabel('Password').fill(OWNER_PASSWORD);
  await other.getByRole('button', { name: 'Sign in' }).click();
  // AUTH-11: a wrong code keeps the code page.
  await other.getByLabel('Code from your authenticator app').fill('000000');
  await other.getByRole('button', { name: 'Verify' }).click();
  await expect(other.getByText('The code is wrong or has expired.')).toBeVisible();
  await expect(other).toHaveURL(/\/login/);
  await other.getByLabel('Code from your authenticator app').fill(totp(key));
  await other.getByRole('button', { name: 'Verify' }).click();
  await other.waitForURL((url) => !url.pathname.startsWith('/login'));
  await other.context().close();

  // AUTH-11: a code from 3 minutes ago is refused by the API too.
  const anon = await anonymous();
  const start = await ok(await anon.post('/api/auth/login', { data: { email: biz.email, password: OWNER_PASSWORD } }));
  expect(start.twoStep).toBe(true);
  expect((await anon.post('/api/auth/login/code', { data: { challenge: start.challenge, code: totp(key, -6) } })).status()).toBe(401);

  // AUTH-10: a backup code works once.
  const first = await ok(await anon.post('/api/auth/login', { data: { email: biz.email, password: OWNER_PASSWORD } }));
  expect((await anon.post('/api/auth/login/code', { data: { challenge: first.challenge, code: codes[0] } })).status()).toBe(200);
  const status = await ok(await anon.get('/api/auth/2fa'));
  expect(status.recoveryCodesLeft).toBe(9);
  await anon.post('/api/auth/logout');
  const again = await ok(await anon.post('/api/auth/login', { data: { email: biz.email, password: OWNER_PASSWORD } }));
  expect((await anon.post('/api/auth/login/code', { data: { challenge: again.challenge, code: codes[0] } })).status()).toBe(401);
  await anon.dispose();
});

test('AUTH-12 changing the password signs out the other device and keeps this one', async ({ page }) => {
  test.setTimeout(180_000);
  const biz = await newBusiness('E2E Auth Pass');
  const phone = await apiAs(biz.email, OWNER_PASSWORD);
  await signIn(page, biz.email, OWNER_PASSWORD);
  await page.goto('/account/security');
  await page.getByLabel('Current password').fill(OWNER_PASSWORD);
  await page.getByLabel('New password', { exact: true }).fill('Changed#E2E123');
  await page.getByLabel('Type the new password again').fill('Changed#E2E123');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed. Other devices are signed out.')).toBeVisible();
  expect((await page.request.get('/api/auth/me')).status()).toBe(200);
  // Other sessions end within a minute (security stamp check).
  await expect.poll(async () => (await phone.get('/api/admin/settings')).status(), { timeout: 100_000, intervals: [5_000] }).toBe(401);
  const anon = await anonymous();
  expect((await anon.post('/api/auth/login', { data: { email: biz.email, password: OWNER_PASSWORD } })).status()).toBe(401);
  expect((await anon.post('/api/auth/login', { data: { email: biz.email, password: 'Changed#E2E123' } })).status()).toBe(200);
  await anon.dispose();
  await phone.dispose();
});

test('AUTH-13 password change refuses a wrong current password, different new passwords and a weak one', async ({ page }) => {
  const biz = await newBusiness('E2E Auth Pass Neg');
  const wrong = await biz.api.post('/api/auth/password', { data: { currentPassword: 'Nope#12345', newPassword: 'Changed#E2E123' } });
  await expectRefused(wrong, 400, 'The current password is not right.');
  const weak = await biz.api.post('/api/auth/password', { data: { currentPassword: OWNER_PASSWORD, newPassword: 'abc12345' } });
  expect(weak.status()).toBe(400);
  expect(await errorOf(weak)).not.toBe('');
  const short = await biz.api.post('/api/auth/password', { data: { currentPassword: OWNER_PASSWORD, newPassword: 'Ab#1' } });
  await expectRefused(short, 400, 'Passwords must be at least 8 characters.');

  await signIn(page, biz.email, OWNER_PASSWORD);
  await page.goto('/account/security');
  await page.getByLabel('Current password').fill(OWNER_PASSWORD);
  await page.getByLabel('New password', { exact: true }).fill('Changed#E2E123');
  await page.getByLabel('Type the new password again').fill('Changed#E2E124');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('The two new passwords are not the same')).toBeVisible();
  expect((await biz.api.post('/api/auth/logout')).ok()).toBe(true);
  const anon = await anonymous();
  expect((await anon.post('/api/auth/login', { data: { email: biz.email, password: OWNER_PASSWORD } })).status()).toBe(200);
  await anon.dispose();
});

test('AUTH-15 owner resets a waiter password: only the new one works', async () => {
  const waiter = await addStaff(owner, 'waiter', `E2E Auth Reset ${uid()}`);
  await ok(await owner.post(`/api/staff/${waiter.id}/password`, { data: { password: 'Reset#E2E123' } }));
  const empty = await owner.post(`/api/staff/${waiter.id}/password`, { data: { password: '' } });
  await expectRefused(empty, 400, 'Enter a password.');
  const anon = await anonymous();
  expect((await anon.post('/api/auth/login', { data: { email: waiter.email, password: STAFF_PASSWORD } })).status()).toBe(401);
  expect((await anon.post('/api/auth/login', { data: { email: waiter.email, password: 'Reset#E2E123' } })).status()).toBe(200);
  await anon.dispose();
});

test('AUTH-16 each role gets its own menus', async ({ browser }) => {
  const id = uid();
  const roles = {
    manager: await addStaff(owner, 'manager', `E2E Menus Mgr ${id}`),
    cashier: await addStaff(owner, 'cashier', `E2E Menus Cash ${id}`),
    waiter: await addStaff(owner, 'waiter', `E2E Menus Wait ${id}`),
  };
  const navOf = async (email: string) => {
    const page = await pageAs(browser, email, STAFF_PASSWORD);
    await page.goto('/pos');
    return { page, nav: page.getByRole('navigation', { name: 'Main' }) };
  };

  const manager = await navOf(roles.manager.email);
  await expect(manager.nav.getByText('POS', { exact: true })).toBeVisible();
  await expect(manager.nav.getByText('Reports', { exact: true })).toBeVisible();
  await expect(manager.nav.getByText('Menu & stock', { exact: true })).toBeVisible();
  expect((await manager.page.request.get('/api/admin/audit')).status()).toBe(403);
  await manager.page.goto('/admin/activity');
  await expect(manager.page.getByText('You do not have access to this page.')).toBeVisible();

  const cashier = await navOf(roles.cashier.email);
  await expect(cashier.nav.getByText('POS', { exact: true })).toBeVisible();
  await expect(cashier.nav.getByText('Reports', { exact: true })).toHaveCount(0);
  await expect(cashier.nav.getByText('Admin', { exact: true })).toHaveCount(0);

  const waiter = await navOf(roles.waiter.email);
  await expect(waiter.nav.getByText('POS', { exact: true })).toBeVisible();
  await expect(waiter.nav.getByText('Orders', { exact: true })).toHaveCount(0);
  await expect(waiter.nav.getByText('Reports', { exact: true })).toHaveCount(0);
  await expect(waiter.nav.getByText('Admin', { exact: true })).toHaveCount(0);
  for (const p of [manager.page, cashier.page, waiter.page]) await p.context().close();
});

test('AUTH-17 a waiter cannot open owner or report pages by typing the address', async ({ browser }) => {
  const waiter = await addStaff(owner, 'waiter', `E2E Auth Url ${uid()}`);
  const page = await pageAs(browser, waiter.email, STAFF_PASSWORD);
  for (const path of ['/admin/staff', '/reports/day', '/admin/settings']) {
    await page.goto(path);
    await expect(page.getByText('You do not have access to this page.')).toBeVisible();
  }
  expect((await page.request.get('/api/staff')).status()).toBe(403);
  await page.context().close();
});
