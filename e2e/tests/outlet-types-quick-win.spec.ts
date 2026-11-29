import { test, expect, request } from '@playwright/test';
import { BASE_URL, ownerApi, signIn, uid } from './support/pos';

// OT1: the E2E server has no platform account, so the platform flow is covered by OutletTypesQuickWinTests (xUnit);
// here the owner screen and the refusals. Data names start with OTQ plus uid().

test('OTQ1 the owner sees the outlet type name in Gujarati on Settings', async ({ page }) => {
  const GU: Record<string, string> = {
    'restaurant': 'રેસ્ટોરન્ટ',
    'cafe': 'કૅફે',
    'takeaway-counter': 'ટેકઅવે કાઉન્ટર',
    'cloud-kitchen': 'ક્લાઉડ કિચન',
    'bakery': 'બેકરી',
    'dairy': 'ડેરી',
    'sweet-shop': 'મીઠાઈ અને ફરસાણની દુકાન',
    'ice-cream-parlour': 'આઇસક્રીમ પાર્લર',
    'juice-bar': 'જ્યુસ સેન્ટર',
    'tea-stall': 'ચા અને કૉફીની કીટલી',
    'pan-shop': 'પાનનો ગલ્લો',
  };

  const api = await ownerApi();
  const response = await api.get('/api/admin/settings/outlet-type');
  expect(response.status()).toBe(200);
  const data = await response.json();
  const name = GU[data.outletType] ?? data.name;

  await signIn(page);
  await page.evaluate(() => localStorage.setItem('pos.lang', 'gu'));
  await page.goto(`${BASE_URL}/admin/settings`);
  await expect(page.getByText(`આઉટલેટનો પ્રકાર: ${name} (તમારા પ્રોવાઇડરે નક્કી કરેલ)`)).toBeVisible();
});

test('OTQ2 an owner cannot list the types or add a sweet shop', async () => {
  const api = await ownerApi();
  expect((await api.get('/api/platform/outlet-types')).status()).toBe(403);
  const create = await api.post('/api/platform/tenants', {
    data: {
      restaurantName: `OTQ Sweets ${uid()}`, outletName: 'Main', ownerName: 'OTQ Owner', ownerEmail: `otq-${uid()}@e2e.local`,
      ownerPassword: 'Owner#2026xy', outletType: 'sweet-shop',
    },
  });
  expect(create.status()).toBe(403);
});

test('OTQ3 a stranger is refused', async () => {
  const anon = await request.newContext({ baseURL: BASE_URL });
  expect([401, 403, 302]).toContain((await anon.get('/api/platform/outlet-types', { maxRedirects: 0 })).status());
  expect([401, 403, 302]).toContain((await anon.post('/api/platform/tenants', { data: { outletType: 'pan-shop' }, maxRedirects: 0 })).status());
  await anon.dispose();
});
