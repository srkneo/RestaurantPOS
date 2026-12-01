import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, PLATFORM_EMAIL, PLATFORM_PASSWORD, ok, ownerApi, platformApi, signIn, uid } from './support/pos';

// UX1: Platform Businesses table shows Outlet type column, Features button + More menu per row (with Disable last in red + confirm),
// cards on phone, and owner still receives 403 on /api/platform.
test('UX1 platform opens More, sees actions per business, cancels Disable, and renders cards on phone', async ({ page }) => {
  const id = uid();
  const emptyName = `UX1 Dairy ${id}`;
  const seededName = `UX1 Seeded ${id}`;
  const platform = await platformApi();
  try {
    await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: emptyName,
        outletName: 'Main',
        ownerName: 'UX1 Owner',
        ownerEmail: `ux1-empty-${id}@e2e.local`,
        ownerPassword: OWNER_PASSWORD,
        outletType: 'dairy',
      },
    }));
    const seeded = await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: seededName,
        outletName: 'Main',
        ownerName: 'UX1 Owner 2',
        ownerEmail: `ux1-seeded-${id}@e2e.local`,
        ownerPassword: OWNER_PASSWORD,
        outletType: 'cafe',
      },
    }));
    await ok(await platform.post(`/api/platform/tenants/${seeded.id}/demo`));
  } finally {
    await platform.dispose();
  }

  await signIn(page, PLATFORM_EMAIL, PLATFORM_PASSWORD);
  await page.goto('/platform');

  await expect(page.getByRole('columnheader', { name: 'Outlet type' })).toBeVisible();
  await page.getByLabel('Search businesses').fill(`UX1`);

  const emptyRow = page.locator('tbody tr').filter({ hasText: emptyName });
  await expect(emptyRow.getByText('Dairy', { exact: true })).toBeVisible();
  await expect(emptyRow.getByRole('button', { name: 'Features', exact: true })).toBeVisible();
  await expect(emptyRow.getByRole('button', { name: 'Disable', exact: true })).toBeHidden();

  await emptyRow.getByRole('button', { name: 'More', exact: true }).click();
  const emptyMenu = emptyRow.locator('.pos-more-menu.open');
  await expect(emptyMenu).toBeVisible();
  await expect(emptyMenu.getByRole('button', { name: 'Payment', exact: true })).toBeVisible();
  await expect(emptyMenu.getByRole('link', { name: 'Activity log', exact: true })).toBeVisible();
  await expect(emptyMenu.getByRole('button', { name: 'Demo data', exact: true })).toBeVisible();
  const supportBtn = emptyMenu.getByRole('button', { name: 'Support login', exact: true });
  await expect(supportBtn).toBeVisible();
  await expect(supportBtn).not.toHaveClass(/text-danger/);
  const disableBtn = emptyMenu.getByRole('button', { name: 'Disable', exact: true });
  await expect(disableBtn).toBeVisible();
  await expect(disableBtn).toHaveClass(/text-danger/);

  await disableBtn.click();
  const confirmDialog = page.getByRole('dialog');
  await expect(confirmDialog.getByText(`Disable ${emptyName}?`)).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirmDialog).toHaveCount(0);
  await expect(emptyRow.getByText('Active', { exact: true })).toBeVisible();

  const seededRow = page.getByRole('row').filter({ hasText: seededName });
  await seededRow.getByRole('button', { name: 'More', exact: true }).click();
  const seededMenu = seededRow.locator('.pos-more-menu.open');
  await expect(seededMenu).toBeVisible();
  await expect(seededMenu.getByRole('button', { name: 'Demo data', exact: true })).toHaveCount(0);
  await seededRow.getByRole('button', { name: 'More', exact: true }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(emptyRow.getByRole('button', { name: 'More', exact: true })).toBeVisible();
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(fits).toBe(true);
});

test('UX1 owner still gets 403 on /api/platform', async () => {
  const owner = await ownerApi();
  try {
    expect((await owner.get('/api/platform/tenants')).status()).toBe(403);
    expect((await owner.post('/api/platform/tenants/1/disable')).status()).toBe(403);
  } finally {
    await owner.dispose();
  }
});
