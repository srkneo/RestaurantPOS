import { test, expect, request } from '@playwright/test';
import { BASE_URL, ownerApi } from './support/pos';

// C9b: the platform changes a business's outlet type or features later. The E2E server has no platform account, so the
// platform flow itself is covered by PlatformFeaturesTests (xUnit) and PlatformFeatures.test.jsx (Vitest). Here: an owner
// cannot change the features of a business (not even their own) and a stranger is refused; the owner's features stay the same.

test('FE1 an owner cannot change the outlet type or features, and keeps the features they had', async () => {
  const owner = await ownerApi();
  const before = await owner.get('/api/me/capabilities');
  expect(before.status()).toBe(200);
  const keys = (await before.json()).capabilities;

  const own = await owner.put('/api/platform/tenants/1/features', { data: { outletType: 'custom', capabilities: [] } });
  expect(own.status()).toBe(403);
  const other = await owner.put('/api/platform/tenants/2/features', { data: { outletType: 'dairy' } });
  expect(other.status()).toBe(403);

  const after = await owner.get('/api/me/capabilities');
  expect((await after.json()).capabilities).toEqual(keys);
});

test('FE2 a stranger is refused', async () => {
  const anon = await request.newContext({ baseURL: BASE_URL });
  const res = await anon.put('/api/platform/tenants/1/features', { data: { outletType: 'cafe' }, maxRedirects: 0 });
  expect([401, 403, 302]).toContain(res.status());
});
