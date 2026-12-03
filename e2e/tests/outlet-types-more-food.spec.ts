import { test, expect, request } from '@playwright/test';
import { BASE_URL, ownerApi, uid } from './support/pos';

// OT2 negative cases, written by Claude: only the platform may add a business of the new types. Data names start with OTM plus uid().

test('OTM1 an owner cannot add a food truck, fruit shop or meat shop', async () => {
  const api = await ownerApi();
  for (const outletType of ['food-truck', 'fruit-veg-shop', 'meat-fish-shop']) {
    const create = await api.post('/api/platform/tenants', {
      data: {
        restaurantName: `OTM ${outletType} ${uid()}`, outletName: 'Main', ownerName: 'OTM Owner', ownerEmail: `otm-${uid()}@e2e.local`,
        ownerPassword: 'Owner#2026xy', outletType,
      },
    });
    expect(create.status()).toBe(403);
  }
});

test('OTM2 a stranger cannot add a food truck', async () => {
  const anon = await request.newContext({ baseURL: BASE_URL });
  expect([401, 403, 302]).toContain((await anon.post('/api/platform/tenants', { data: { outletType: 'food-truck' }, maxRedirects: 0 })).status());
  await anon.dispose();
});
