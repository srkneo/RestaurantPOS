import { test, expect } from '@playwright/test';
import { signIn, ok, OWNER_PASSWORD } from './support/pos';
import { apiAs } from './support/biz';
import { groceryShop, staffOf } from './support/grocery';

// IMP1 (22 Dec 2026): the shop's own product list from Excel or CSV (GIMP-01 to GIMP-04).
// A real workbook (made with Excel's file format): a line with the shop's name, then headings of another software; the barcode is a number cell.
const XLSX = [
  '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',
].join('');
const xlsx = { name: 'old software.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(XLSX, 'base64') };
const csv = (text: string) => ({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from(text, 'utf8') });

test('GIMP-01 an Excel list is checked, added with its stock, and sold at the counter', async ({ page }) => {
  const shop = await groceryShop('GE2E Imp', { products: [] });
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/products');
  const panel = page.getByTestId('retail-import');
  await panel.getByText('Import products from Excel or CSV').click();
  await panel.getByLabel('Choose Excel or CSV file').setInputFiles(xlsx);
  const check = page.getByTestId('retail-import-check');
  await expect(check.getByRole('heading')).toHaveText('old software.xlsx: 2 new products');
  await expect(check).toContainText('2 start with stock from the file.');
  await expect(check).toContainText('Selling price (Sale Rate)');
  await expect(check).toContainText('Not used: Remarks');
  await expect(check).toContainText('IMP Soap 100 g: MRP ₹42, price ₹40, GST 18%');
  // The check adds nothing.
  expect(await ok(await shop.api.get('/api/retail/products?all=true'))).toEqual([]);

  await check.getByRole('button', { name: 'Add 2 products' }).click();
  await expect(page.getByText('2 products added.')).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'IMP Soap 100 g' })).toBeVisible();
  await page.goto('/retail/stock');
  await expect(page.getByRole('row').filter({ hasText: 'IMP Rice loose' })).toContainText('12.5');
  await page.goto('/retail/billing');
  await page.getByLabel('Scan barcode or type code or name').fill('8901234500019');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Quantity of IMP Soap 100 g')).toHaveValue('1');

  // GIMP-02: the same file again finds nothing new.
  await page.goto('/retail/products');
  await panel.getByText('Import products from Excel or CSV').click();
  await panel.getByLabel('Choose Excel or CSV file').setInputFiles(xlsx);
  await expect(check).toContainText('2 are already in your shop and stay as they are.');
  await expect(check.getByRole('button', { name: /^Add/ })).toHaveCount(0);
});

test('GIMP-03 wrong files add nothing and say which rows to fix (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Imp', { products: [] });
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/products');
  const panel = page.getByTestId('retail-import');
  await panel.getByText('Import products from Excel or CSV').click();
  const file = panel.getByLabel('Choose Excel or CSV file');
  await file.setInputFiles(csv('Name,MRP,Selling price\nGood,10,9\nBad,ten,9\nHigh,10,11\n'));
  await expect(panel.getByRole('alert')).toContainText('Nothing was added. Fix these rows and choose the file again.');
  await expect(panel.getByRole('alert').getByRole('listitem')).toHaveText(['Row 3: The MRP must be a number.', 'Row 4: The selling price cannot be more than the MRP.']);
  await file.setInputFiles(csv('Salt,28\n'));
  await expect(panel.getByRole('alert')).toContainText('The file needs a row of headings with at least Name and MRP.');
  await file.setInputFiles({ ...xlsx, buffer: Buffer.from('PK broken') });
  await expect(panel.getByRole('alert')).toContainText('This file could not be read.');
  expect(await ok(await shop.api.get('/api/retail/products?all=true'))).toEqual([]);
});

test('GIMP-04 a cashier cannot import (API, neg)', async () => {
  const shop = await groceryShop('GE2E Imp', { products: [] });
  const cashier = await staffOf(shop, 'cashier');
  const api = await apiAs(cashier.email, cashier.password);
  expect((await api.post('/api/retail/products/import?save=true', { multipart: { file: csv('Name,MRP\nSalt,28\n') } })).status()).toBe(403);
  expect(await ok(await shop.api.get('/api/retail/products?all=true'))).toEqual([]);
});
