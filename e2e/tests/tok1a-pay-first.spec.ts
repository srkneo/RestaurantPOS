import { test, expect } from '@playwright/test';
import { OWNER_PASSWORD, addOnPos, ok, platformApi, signIn, uid } from './support/pos';

test('TOK1a: takeaway counter opens bill right away, UPI payment keeps order on kitchen, bill shows big token; off keeps bill closed', async ({ page }) => {
  const id = uid();
  const ownerEmail = `tok1a-${id}@e2e.local`;
  const platform = await platformApi();
  try {
    const created = await ok(await platform.post('/api/platform/tenants', {
      data: {
        restaurantName: `Token Counter ${id}`,
        outletName: 'Main',
        ownerName: 'Token Owner',
        ownerEmail,
        ownerPassword: OWNER_PASSWORD,
        outletType: 'takeaway-counter',
      },
    }));
    await ok(await platform.post(`/api/platform/tenants/${created.id}/demo`));
  } finally {
    await platform.dispose();
  }

  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });

  await signIn(page, ownerEmail, OWNER_PASSWORD);
  await page.goto('/pos');
  await addOnPos(page, 'Vada Pav');
  await page.getByRole('button', { name: 'Place order' }).click();

  const billDialog = page.getByRole('dialog');
  await expect(billDialog).toBeVisible();
  await billDialog.getByRole('button', { name: 'Make bill' }).click();
  await expect(billDialog.getByRole('heading', { name: /^Bill / })).toBeVisible();

  await billDialog.getByRole('button', { name: 'UPI', exact: true }).click();
  await billDialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(billDialog.getByText('Paid in full')).toBeVisible();

  await billDialog.getByRole('button', { name: 'Print bill' }).click();
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.find((u) => u.startsWith('/print/bill/')) ?? ''))
    .toMatch(/^\/print\/bill\/\d+/);
  const printPath = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.find((u) => u.startsWith('/print/bill/'))!);

  await billDialog.getByRole('button', { name: 'Close' }).last().click();
  await expect(billDialog).toHaveCount(0);

  await page.goto(printPath.replace(/\?.*$/, ''));
  const bigToken = page.getByTestId('bill-big-token');
  await expect(bigToken).toBeVisible();
  await expect(bigToken).toContainText('TOKEN');
  await expect(bigToken.locator('.receipt-token-big')).toContainText(/\d+/);

  await page.goto('/kitchen');
  await expect(page.getByText('Vada Pav').first()).toBeVisible();

  // Negative / switched-off setting: unchecking payFirst stops automatic bill opening
  await page.goto('/admin/settings');
  const payFirstBox = page.getByLabel('Open the bill right after Place order (pay first)');
  await expect(payFirstBox).toBeChecked();
  await payFirstBox.uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();

  await page.goto('/pos');
  await addOnPos(page, 'Vada Pav');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByText(/Order placed\. Token \d+/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
