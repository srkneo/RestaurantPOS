import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, ok, platformApi, signIn, ticket, uid } from './support/pos';

// KDSR1: a ready token can be handed over from the kitchen screen; it then leaves the token screen.
test('KDSR1: Handed over on the kitchen screen removes the ready token from the kitchen and token screens', async ({ browser }) => {
  const id = uid();
  const ownerEmail = `kdsr1-${id}@e2e.local`;
  const platform = await platformApi();
  try {
    const created = await ok(await platform.post('/api/platform/tenants', {
      data: { restaurantName: `Handover ${id}`, outletName: 'Main', ownerName: 'Handover Owner', ownerEmail, ownerPassword: OWNER_PASSWORD, outletType: 'takeaway-counter' },
    }));
    await ok(await platform.post(`/api/platform/tenants/${created.id}/demo`));
  } finally {
    await platform.dispose();
  }

  const context = await browser.newContext();
  try {
    const kitchen = await context.newPage();
    await signIn(kitchen, ownerEmail, OWNER_PASSWORD);
    await kitchen.goto('/kitchen');
    await expect(kitchen.getByRole('heading', { name: 'Kitchen', exact: true })).toBeVisible({ timeout: 15_000 });
    const tokens = await context.newPage();
    await tokens.goto('/tokens');

    const menu = await ok(await kitchen.request.get('/api/menuitems'));
    const placed = await ok(await kitchen.request.post('/api/orders', { data: { orderType: 'Takeaway', items: [{ menuItemId: menu[0].id, quantity: 1 }] } }));
    const token = String(placed.tokenNumber);
    const card = ticket(kitchen, token);
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card.getByRole('button', { name: 'Mark ready' }).click();

    const strip = kitchen.getByRole('region', { name: 'Ready tokens' });
    const item = strip.getByRole('listitem').filter({ hasText: `Token ${token}` });
    await expect(item).toBeVisible({ timeout: 10_000 });
    await expect(tokens.getByRole('region', { name: 'Ready to collect' }).getByText(token, { exact: true })).toBeVisible({ timeout: 10_000 });

    await item.getByRole('button', { name: 'Handed over' }).click();
    await expect(kitchen.getByText(`Token ${token} done.`)).toBeVisible();
    await expect(item).toHaveCount(0);
    await expect(tokens.getByRole('region', { name: 'Ready to collect' }).getByText(token, { exact: true })).toHaveCount(0, { timeout: 10_000 });
  } finally {
    await context.close();
  }
});
