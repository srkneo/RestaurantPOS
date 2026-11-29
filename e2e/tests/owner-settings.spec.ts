import { test, expect } from '@playwright/test';
import { BASE_URL, ownerApi, signIn } from './support/pos';

// C9c: the platform sets the outlet type and its features. The owner sees the type on Settings, has no quick setup and no
// kitchen screen / simple counter switch, and still saves the operational settings. The server refuses the controlled ones.

test('OS1 the owner sees the outlet type, no quick setup or feature switches, and can still save settings', async ({ page }) => {
  const api = await ownerApi();
  const before = await (await api.get('/api/admin/settings')).json();

  await signIn(page);
  await page.goto(`${BASE_URL}/admin/settings`);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await expect(page.getByText(/^Outlet type: .+ \(set by your provider\)$/)).toBeVisible();
  await expect(page.getByText('Quick setup')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Takeaway counter' })).toHaveCount(0);
  await expect(page.getByLabel('Use the kitchen screen')).toHaveCount(0);
  await expect(page.getByLabel(/Simple counter/)).toHaveCount(0);

  const next = before.firstToken === 7 ? 8 : 7;
  await page.getByLabel('First token of the day').fill(String(next));
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();

  const after = await (await api.get('/api/admin/settings')).json();
  expect(after.firstToken).toBe(next);
  expect(after.kitchenScreenEnabled).toBe(before.kitchenScreenEnabled);
  expect(after.simpleCounter).toBe(before.simpleCounter);
  expect((await api.put('/api/admin/settings', { data: before })).status()).toBe(200);
});

test('OS2 the server refuses the quick setup and a kitchen screen or simple counter change', async () => {
  const api = await ownerApi();
  const preset = await api.post('/api/admin/settings/preset', { data: { preset: 'cafe' } });
  expect(preset.status()).toBe(403);
  expect((await preset.json()).message).toBe('The outlet type is set by your provider. Ask them to change it.');

  const current = await (await api.get('/api/admin/settings')).json();
  const kitchen = await api.put('/api/admin/settings', { data: { ...current, kitchenScreenEnabled: !current.kitchenScreenEnabled } });
  expect(kitchen.status()).toBe(403);
  expect((await kitchen.json()).message).toBe('The kitchen screen is set by your provider. Ask them to change it.');
  const simple = await api.put('/api/admin/settings', { data: { ...current, simpleCounter: !current.simpleCounter } });
  expect(simple.status()).toBe(403);
  expect((await simple.json()).message).toBe('Simple counter is set by your provider. Ask them to change it.');

  const after = await (await api.get('/api/admin/settings')).json();
  expect(after).toEqual(current);

  const type = await api.get('/api/admin/settings/outlet-type');
  expect(type.status()).toBe(200);
  expect(typeof (await type.json()).name).toBe('string');
});
