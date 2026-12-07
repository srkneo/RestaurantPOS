import { test, expect } from '@playwright/test';
import { addOnPos, OWNER_PASSWORD, ok, platformApi, signIn, uid } from './support/pos';

const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

test('PRN1: desktop hides Android printer app; Android lists it and triggers intent:// on Print bill', async ({ browser }) => {
  const id = uid();
  const ownerEmail = `prn1-${id}@e2e.local`;
  const platform = await platformApi();
  try {
    const created = await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: `Android Print ${id}`,
        outletName: 'Main',
        ownerName: 'Print Owner',
        ownerEmail,
        ownerPassword: OWNER_PASSWORD,
        outletType: 'takeaway-counter',
      },
    }));
    await ok(await platform.post(`/api/platform/tenants/${created.id}/demo`));
  } finally {
    await platform.dispose();
  }

  // Negative: desktop browser must not show Android printer app option
  const desktopCtx = await browser.newContext();
  try {
    const desktopPage = await desktopCtx.newPage();
    await signIn(desktopPage, ownerEmail, OWNER_PASSWORD);
    await desktopPage.goto('/admin/billing');
    await expect(desktopPage.getByLabel('Print with')).toBeVisible();
    await expect(desktopPage.getByRole('option', { name: 'Android printer app (Open ESC/POS Print Service)' })).toHaveCount(0);
  } finally {
    await desktopCtx.close();
  }

  // Android: option listed, selectable, and printing navigates toward intent://
  const androidCtx = await browser.newContext({ userAgent: ANDROID_UA });
  try {
    const page = await androidCtx.newPage();
    const intents: string[] = [];
    page.on('request', (req) => {
      if (req.url().startsWith('intent://')) intents.push(req.url());
    });

    await signIn(page, ownerEmail, OWNER_PASSWORD);
    await page.goto('/admin/billing');
    const routeSelect = page.getByLabel('Print with');
    await expect(routeSelect.locator('option', { hasText: 'Android printer app (Open ESC/POS Print Service)' })).toHaveCount(1);
    await routeSelect.selectOption('android-app');
    await expect(page.getByText(/Install the free Open ESC\/POS Print Service app/)).toBeVisible();

    await page.goto('/pos');
    await addOnPos(page, 'Vada Pav');
    await page.getByRole('button', { name: 'Place order' }).click();

    const billDialog = page.getByRole('dialog');
    await expect(billDialog).toBeVisible();
    await billDialog.getByRole('button', { name: 'Make bill' }).click();
    await expect(billDialog.getByRole('heading', { name: /^Bill / })).toBeVisible();

    await billDialog.getByRole('button', { name: 'Print bill' }).click();
    await expect.poll(() => intents.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
    expect(intents[0].startsWith('intent://')).toBe(true);
  } finally {
    await androidCtx.close();
  }
});
