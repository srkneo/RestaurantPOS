import { test, expect, request } from '@playwright/test';
import { BASE_URL, ownerApi, uid } from './support/pos';

// C9: the platform chooses the outlet type and features in Add business. The E2E server has no platform account, so the
// platform flow itself is covered by PlatformOutletTypeTests (xUnit) and PlatformPage.test.jsx (Vitest). Here: nobody else may use it.

test('OT1 an owner cannot read the outlet types or add a business with a type', async () => {
  const owner = await ownerApi();
  expect((await owner.get('/api/platform/outlet-types')).status()).toBe(403);
  const create = await owner.post('/api/platform/tenants', {
    data: {
      restaurantName: `OT1 Dairy ${uid()}`, outletName: 'Main', ownerName: 'OT1 Owner', ownerEmail: `ot1-${uid()}@e2e.local`,
      ownerPassword: 'Owner#2026xy', outletType: 'dairy', capabilities: ['stock'],
    },
  });
  expect(create.status()).toBe(403);
});

test('OT2 a stranger is refused', async () => {
  const anon = await request.newContext({ baseURL: BASE_URL });
  expect([401, 403, 302]).toContain((await anon.get('/api/platform/outlet-types', { maxRedirects: 0 })).status());
  expect([401, 403, 302]).toContain((await anon.post('/api/platform/tenants', { data: { outletType: 'cafe' }, maxRedirects: 0 })).status());
});
