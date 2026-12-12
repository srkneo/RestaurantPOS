import { test, expect, request, type Browser } from '@playwright/test';
import { BASE_URL, addStaff, ok, ownerApi, signIn, uid } from './support/pos';

// GST1b2: GST section of the Reports page and the GSTR-1 downloads of a month. The e2e outlet is shared by every spec
// and may have no GSTIN, so the first test reads GET /api/reports/gst and checks the GSTIN line or the Store message.

async function reportsPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await context.newPage();
  await signIn(page);
  await page.goto('/admin/reports');
  return page;
}

test('GST1b2 owner sees the GST report and downloads GSTR-1 as Excel CSV', async ({ browser }) => {
  const api = await ownerApi();
  const gst = await ok(await api.get('/api/reports/gst'));
  const month = String(gst.to).slice(0, 7);

  const page = await reportsPage(browser);
  const section = page.getByRole('region', { name: 'GST report', exact: true });
  await expect(section.getByText('GST bills', { exact: true })).toBeVisible();
  await expect(section.getByText('Net GST (after credit notes)', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bill and credit note numbers', exact: true })).toBeVisible();
  if (gst.gstin) {
    await expect(section.getByText(`GSTIN ${gst.gstin}`, { exact: true })).toBeVisible();
    await expect(section.getByRole('link', { name: 'Download GSTR-1 (JSON)' })).toHaveCount(1);
  } else {
    await expect(section.getByText('Add your GSTIN in Store first: GSTR-1 is filed for a GSTIN.', { exact: true })).toBeVisible();
    await expect(section.getByRole('link', { name: 'Download GSTR-1 (JSON)' })).toHaveCount(0);
  }

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    section.getByRole('link', { name: 'Download GSTR-1 (Excel CSV)' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`gstr1-${month}.csv`);
  await page.context().close();
});

test('GST1b2 a cleared month shows a message, a wrong month is refused, and a cashier has no GST report (negative)', async ({ browser }) => {
  const page = await reportsPage(browser);
  const section = page.getByRole('region', { name: 'GST report', exact: true });
  await expect(section.getByRole('link', { name: 'Download GSTR-1 (Excel CSV)' })).toHaveCount(1);
  await section.getByLabel('GSTR-1 month').fill('');
  await expect(section.getByText('Pick a month to download GSTR-1.', { exact: true })).toBeVisible();
  await expect(section.getByRole('link', { name: 'Download GSTR-1 (Excel CSV)' })).toHaveCount(0);
  await page.context().close();

  const api = await ownerApi();
  const wrong = await api.get('/api/reports/gstr1.csv?month=2026-13');
  expect(wrong.status(), await wrong.text()).toBe(400);

  const cashier = await addStaff(api, 'cashier', `Gst Cashier ${uid()}`);
  const cashierPage = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await signIn(cashierPage, cashier.email, cashier.password);
  await cashierPage.goto('/admin/reports');
  await expect(cashierPage.getByText('You do not have access to this page.')).toBeVisible();
  await expect(cashierPage.getByRole('region', { name: 'GST report', exact: true })).toHaveCount(0);
  await cashierPage.context().close();

  const cashierApi = await request.newContext({ baseURL: BASE_URL });
  await ok(await cashierApi.post('/api/auth/login', { data: { email: cashier.email, password: cashier.password } }));
  expect((await cashierApi.get('/api/reports/gst')).status()).toBe(403);
  await cashierApi.dispose();
});
