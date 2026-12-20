import { test, expect } from '@playwright/test';
import { ok, ownerApi, signIn, uid } from './support/pos';

// RTL09b (Mahesh, 15 Dec 2026): the owner opens Grocery reports and sees today's sales, money in, GST with a CSV for
// the accountant and the stock value. Other tests sell at the same time, so the checks compare before and after.
test('RTL09b owner sees grocery reports for today and downloads the GST CSV', async ({ page }) => {
  const id = uid();
  const api = await ownerApi();
  const product = await ok(await api.post('/api/retail/products', { data: { name: `Rtl Report Ghee ${id}`, gstRate: 12, hsn: '0405', mrp: 600, sellingPrice: 560, unit: 'pack' } }));
  const before = await ok(await api.get('/api/retail/reports/sales'));
  await ok(await api.post('/api/retail/sales', { data: { lines: [{ productId: product.id, quantity: 2 }], cash: 1200 } }));
  const after = await ok(await api.get('/api/retail/reports/sales'));
  expect(after.bills).toBeGreaterThanOrEqual(before.bills + 1);
  expect(after.sales).toBeGreaterThanOrEqual(before.sales + 1120);
  expect(after.byHsn.some((row: { hsn: string; rate: number }) => row.hsn === '0405' && row.rate === 12)).toBeTruthy();

  const csv = await api.get(`/api/retail/reports/gst.csv?from=${after.from}&to=${after.to}`);
  expect(csv.status()).toBe(200);
  const text = await csv.text();
  expect(text.startsWith('HSN,GST rate,Taxable value,CGST,SGST,Total tax,Total')).toBeTruthy();
  expect(text).toContain('0405,12.00,');

  const stock = await ok(await api.get('/api/retail/reports/stock-value'));
  expect(typeof stock.sellingValue).toBe('number');

  await signIn(page);
  await page.goto('/retail/reports');
  await expect(page.getByRole('heading', { name: 'Grocery reports' })).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('retail-report-net')).toContainText('₹', { timeout: 5000 });
  await expect(page.getByText('0405', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download GST (CSV)' })).toHaveAttribute('href', `/api/retail/reports/gst.csv?from=${after.from}&to=${after.to}`);
  await expect(page.getByTestId('retail-report-stock-selling')).toContainText('₹');

  // An end date before the start is refused on the screen and by the server (negative).
  await page.getByLabel('From', { exact: true }).fill('2099-01-02');
  await page.getByLabel('To', { exact: true }).fill('2099-01-01');
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByRole('alert')).toContainText('The end date is before the start date.');
  const refused = await api.get('/api/retail/reports/sales?from=2099-01-02&to=2099-01-01');
  expect(refused.status()).toBe(400);
  expect((await refused.json()).message).toBe('The end date is before the start date.');
});
