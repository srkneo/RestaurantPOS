import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, ok, platformApi, signIn, ticket, uid } from './support/pos';

test('TOK1b: token screen speaks when marked Ready and again on Call again, enforces 10s rate limit', async ({ browser }) => {
  const id = uid();
  const ownerEmail = `tok1b-${id}@e2e.local`;
  const platform = await platformApi();
  try {
    const created = await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: `Token Voice ${id}`,
        outletName: 'Main',
        ownerName: 'Voice Owner',
        ownerEmail,
        ownerPassword: OWNER_PASSWORD,
        outletType: 'takeaway-counter',
      },
    }));
    await ok(await platform.post(`/api/platform/tenants/${created.id}/demo`));
  } finally {
    await platform.dispose();
  }

  const context = await browser.newContext();
  try {
    const kitchenPage = await context.newPage();
    await signIn(kitchenPage, ownerEmail, OWNER_PASSWORD);
    await kitchenPage.goto('/kitchen');
    await expect(kitchenPage.getByRole('heading', { name: 'Kitchen', exact: true })).toBeVisible({ timeout: 15_000 });

    const tokenPage = await context.newPage();
    await tokenPage.addInitScript(() => {
      const spoken: string[] = [];
      (window as unknown as { __spoken: string[] }).__spoken = spoken;
      class MockUtterance {
        text: string;
        lang = '';
        voice: unknown = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) { this.text = text; }
      }
      (window as unknown as { SpeechSynthesisUtterance: typeof MockUtterance }).SpeechSynthesisUtterance = MockUtterance;
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          getVoices: () => [{ lang: 'en-IN', name: 'E2E EN' }],
          speak: (u: MockUtterance) => {
            spoken.push(u.text);
            setTimeout(() => u.onend?.(), 10);
          },
          cancel: () => {},
        },
      });
    });

    await tokenPage.goto('/tokens');
    await expect(tokenPage.getByText('Live')).toBeVisible({ timeout: 10_000 });
    await tokenPage.getByRole('button', { name: 'Tap to turn on sound' }).click();
    await expect(tokenPage.getByRole('button', { name: 'Tap to turn on sound' })).toHaveCount(0);

    const menu = await ok(await kitchenPage.request.get('/api/menuitems'));
    const placed = await ok(await kitchenPage.request.post('/api/orders', {
      data: { orderType: 'Takeaway', items: [{ menuItemId: menu[0].id, quantity: 1 }] },
    }));
    const token = String(placed.tokenNumber);

    const card = ticket(kitchenPage, token);
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card.getByRole('button', { name: 'Mark ready' }).click();
    await expect(card).toHaveCount(0);

    const readyRegion = tokenPage.getByRole('region', { name: 'Ready to collect' });
    await expect(readyRegion.getByText(token, { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect.poll(async () => tokenPage.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length), { timeout: 10_000 })
      .toBeGreaterThanOrEqual(2);
    const initialSpoken = await tokenPage.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
    expect(initialSpoken).toContain(`Token ${token} ready`);

    const countBefore = initialSpoken.length;
    const readyStrip = kitchenPage.getByRole('region', { name: 'Ready tokens' });
    await expect(readyStrip.getByText(`Token ${token}`)).toBeVisible({ timeout: 10_000 });
    const callBtn = readyStrip.getByRole('button', { name: 'Call again' });
    await callBtn.click();
    await expect(kitchenPage.getByText(`Calling token ${token}.`)).toBeVisible();

    await expect.poll(async () => tokenPage.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length), { timeout: 10_000 })
      .toBeGreaterThan(countBefore);

    // Negative case: calling again within 10 seconds shows 429 rate-limit message
    await callBtn.click();
    await expect(kitchenPage.getByText('Please wait a few seconds before calling this token again.')).toBeVisible();
  } finally {
    await context.close();
  }
});
