import { test, expect } from '@playwright/test';
import { uid } from './support/pos';

// v2.0 self-signup: a new restaurant starts a 30-day trial from the sign-in page and lands on the setup checklist.
test('S1 a new restaurant signs up for a 30-day trial lands on the setup checklist and can change its type', async ({ page }) => {
  const id = uid();
  await page.goto('/login');
  await page.getByRole('link', { name: 'New business? Start a 30-day free trial' }).click();
  await expect(page.getByRole('heading', { name: 'Start your free trial' })).toBeVisible();
  await expect(page.getByText(/30 days free/)).toBeVisible();

  // SIGN2b: without a type of business nothing starts (negative); the type sets the price.
  await page.getByRole('button', { name: 'Start free trial' }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose your type of business.');
  await page.getByRole('button', { name: 'Tea and coffee stall', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Tea and coffee stall', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel('Business name').fill(`Trial Stall ${id}`);
  await page.getByLabel('Your name').fill('Kiran Patel');
  await page.getByLabel('Email (you sign in with it)').fill(`trial-${id}@test.local`);
  await page.getByLabel('Mobile number').fill(`9${String(Date.now()).slice(-9)}`);
  await page.getByLabel('Password', { exact: true }).fill('Owner#2026xy');
  await page.getByRole('button', { name: 'Start free trial' }).click();
  await page.waitForURL('**/admin/setup');

  const sub = await (await page.request.get('/api/subscription')).json();
  expect(sub.state).toBe('trial');
  expect(sub.daysLeft).toBe(30);
  expect([sub.outletType, sub.tier]).toEqual(['tea-stall', 'shop']);
  expect(sub.regularMonthly).toBe(300);
  const features: string[] = (await (await page.request.get('/api/me/capabilities')).json()).capabilities;
  expect(features).toContain('simple-counter');
  expect(features).not.toContain('tables');

  // The owner changes it: the features change at once and the price of the new type shows.
  await page.goto('/admin/subscription');
  await expect(page.getByTestId('business-type')).toHaveText('Tea and coffee stall');
  await page.getByRole('button', { name: 'Change type of business' }).click();
  await page.getByRole('button', { name: 'Restaurant', exact: true }).click();
  await page.getByRole('button', { name: 'Change type of business' }).click();
  const ask = page.getByRole('dialog', { name: 'Change to Restaurant?' });
  await expect(ask).toContainText('applies from your next payment');
  await ask.getByRole('button', { name: 'Yes, change' }).click();
  await expect(page.getByTestId('business-type')).toHaveText('Restaurant');
  expect((await (await page.request.get('/api/subscription')).json()).regularMonthly).toBe(500);
  expect(await (await page.request.get('/api/tables')).json()).toHaveLength(10);
});
