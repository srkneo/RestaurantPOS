import { expect, type Page } from '@playwright/test';
import { OWNER_PASSWORD, ok, platformApi, signIn, uid } from './pos';

export interface OutletTypeSpec {
  type: string;
  label: string;
  capabilities: string[];
  simpleCounter: boolean;
  orderMode: 'dine-in' | 'takeaway-with-name' | 'takeaway' | 'simple-counter';
  itemName: string;
  weightButton?: string;
}

const ALL_CAPABILITIES = [
  'tables', 'kitchen-screen', 'tokens', 'reservations', 'qr-ordering', 'feedback', 'loyalty',
  'stock', 'recipes', 'combos', 'sell-by-weight', 'simple-counter', 'shifts', 'credit-notes', 'tips', 'expenses',
];
const OFF_TEXT = 'This feature is not in your plan. Ask your provider to switch it on.';

export async function verifyOutletTypeFlow(page: Page, spec: OutletTypeSpec) {
  const id = uid();
  const ownerEmail = `qa3-${spec.type}-${id}@e2e.local`;
  const platform = await platformApi();
  let created: { id: number };
  try {
    created = await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: `QA3 ${spec.label} ${id}`,
        outletName: 'Main',
        ownerName: 'QA3 Owner',
        ownerEmail,
        ownerPassword: OWNER_PASSWORD,
        outletType: spec.type,
      },
    }));
    const demo = await ok(await platform.post(`/api/platform/tenants/${created.id}/demo`));
    expect(demo.items).toBeGreaterThan(0);
    expect(demo.orders).toBe(3);
  } finally {
    await platform.dispose();
  }

  await signIn(page, ownerEmail, OWNER_PASSWORD);

  const meCaps = await ok(await page.request.get('/api/me/capabilities'));
  const enabled = new Set<string>(meCaps.capabilities);
  for (const key of spec.capabilities) expect(enabled.has(key), `expected ${key} on for ${spec.type}`).toBe(true);
  for (const key of ALL_CAPABILITIES) {
    if (!spec.capabilities.includes(key)) {
      expect(enabled.has(key), `expected ${key} off for ${spec.type}`).toBe(false);
    }
  }

  const capsLoaded = page.waitForResponse((r) => r.url().endsWith('/api/me/capabilities') && r.ok());
  await page.goto('/pos');
  await capsLoaded;
  const mainNav = page.getByRole('navigation', { name: 'Main' });

  if (!enabled.has('tables')) {
    await expect(page.getByLabel('Table', { exact: true })).toHaveCount(0);
    await mainNav.getByRole('button', { name: 'Menu & stock', exact: true }).click();
    await expect(mainNav.getByRole('link', { name: 'Tables', exact: true })).toHaveCount(0);
    await mainNav.getByRole('button', { name: 'Menu & stock', exact: true }).click();
  }

  if (!enabled.has('kitchen-screen') && !enabled.has('tokens')) {
    await expect(mainNav.getByRole('button', { name: 'Kitchen', exact: true })).toHaveCount(0);
    await expect(mainNav.getByRole('link', { name: 'Kitchen screen', exact: true })).toHaveCount(0);
    await expect(mainNav.getByRole('link', { name: 'Token screen', exact: true })).toHaveCount(0);
  }

  if (!enabled.has('reservations') || !enabled.has('loyalty')) {
    await mainNav.getByRole('button', { name: 'Orders', exact: true }).click();
    if (!enabled.has('reservations')) {
      await expect(mainNav.getByRole('link', { name: 'Reservations', exact: true })).toHaveCount(0);
    }
    if (!enabled.has('loyalty')) {
      await expect(mainNav.getByRole('link', { name: 'Loyalty guests', exact: true })).toHaveCount(0);
    }
    await mainNav.getByRole('button', { name: 'Orders', exact: true }).click();
  }

  if (!enabled.has('feedback')) {
    await mainNav.getByRole('button', { name: 'Reports', exact: true }).click();
    await expect(mainNav.getByRole('link', { name: 'Feedback', exact: true })).toHaveCount(0);
    await mainNav.getByRole('button', { name: 'Reports', exact: true }).click();
  }

  if (!enabled.has('reservations')) {
    await page.goto('/reservations');
    await expect(page.getByText(OFF_TEXT)).toBeVisible();
    await page.goto('/pos');
  }

  if (spec.orderMode === 'dine-in') {
    // Table 1 is used by DemoData; Table 2 is always free for this outlet.
    await page.getByLabel('Table', { exact: true }).click();
    await page.getByRole('dialog', { name: 'Tables' }).getByRole('button', { name: 'Table 2', exact: true }).click();
  } else if (spec.orderMode === 'takeaway-with-name') {
    await page.getByLabel('Customer name').fill(`QA3 Guest ${id}`);
  }

  const search = page.getByLabel('Search menu');
  await search.fill(spec.itemName);
  await page.getByRole('button', { name: `Add ${spec.itemName}`, exact: true }).click();
  if (spec.weightButton) {
    const weightDialog = page.getByRole('dialog', { name: spec.itemName, exact: true });
    await expect(weightDialog).toBeVisible();
    await weightDialog.getByRole('button', { name: spec.weightButton, exact: true }).click();
    await expect(weightDialog).toHaveCount(0);
  } else {
    await expect(page.getByLabel('Amount in kg')).toHaveCount(0);
  }
  await search.fill('');

  await page.getByRole('button', { name: 'Place order' }).click();
  const billDialog = page.getByRole('dialog');
  const PAY_FIRST_TYPES = new Set(['takeaway-counter', 'juice-bar', 'food-truck', 'cloud-kitchen']);
  if (spec.simpleCounter || PAY_FIRST_TYPES.has(spec.type)) {
    await expect(billDialog).toBeVisible();
  } else {
    await expect(page.getByText(/Order placed\. Token \d+/)).toBeVisible();
    await page.getByRole('button', { name: 'Bill & pay' }).click();
    await expect(billDialog).toBeVisible();
  }

  await billDialog.getByRole('button', { name: 'Make bill' }).click();
  await expect(billDialog.getByRole('heading', { name: /^Bill / })).toBeVisible();
  if (!enabled.has('tips')) {
    await expect(billDialog.getByText('Tip amount')).toHaveCount(0);
  }
  await billDialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(billDialog.getByText('Paid in full')).toBeVisible();

  // QA2b: credit notes and combos follow the switch on the server and on the bill.
  const creditNotes = await page.request.get('/api/credit-notes');
  if (enabled.has('credit-notes')) {
    expect(creditNotes.status()).toBe(200);
  } else {
    expect(creditNotes.status()).toBe(403);
    expect((await creditNotes.json()).message).toBe('Credit notes is not in your plan. Ask your provider to switch it on.');
    await expect(billDialog.getByRole('button', { name: 'Credit note', exact: true })).toHaveCount(0);
  }
  const combo = await page.request.get('/api/admin/menu/items/999999/combo');
  expect(combo.status()).toBe(enabled.has('combos') ? 404 : 403);
}
