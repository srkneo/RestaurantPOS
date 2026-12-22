import { test, expect, type Locator, type Page } from '@playwright/test';
import { addStaff, ok } from './support/pos';
import { apiAs, putStore } from './support/biz';
import { STORE, changeProduct, groceryShop, openCounter, staffOf, type Discount, type Product, type Shop } from './support/grocery';

// GE2E07 (Mahesh, 15 Dec 2026): grocery test plan section 7 (GPRT-01 to GPRT-11).
// Each test pays its bill on the counter screen as a cashier of a fresh grocery business and reads the printed bill
// ("Last bill"). The screen helpers below use ids and classes from RTL04a/RTL04b, so they also work in Gujarati and Hindi.

type Scan = [string, Product];
const scanBox = (page: Page) => page.locator('.retail-scan input');

// Scan each code (a scanner types it and presses Enter), pick the shop discount, take cash/UPI and save the bill.
async function payBill(page: Page, scans: Scan[], pay: { cash?: number; upi?: number; discount?: Discount }) {
  for (const [code, product] of scans) {
    await scanBox(page).fill(code);
    await scanBox(page).press('Enter');
    await expect(page.getByTestId(`retail-line-${product.id}`)).toBeVisible();
  }
  if (pay.discount) await page.locator('#retail-discount').selectOption(String(pay.discount.id));
  await page.locator('.retail-side button.btn-success').click();
  const dialog = page.locator('.pos-dialog');
  if (pay.cash !== undefined) await dialog.locator('#retail-cash').fill(String(pay.cash));
  if (pay.upi !== undefined) await dialog.locator('#retail-upi').fill(String(pay.upi));
  await dialog.locator('button[type=submit]').click();
  const receipt = page.getByTestId('retail-receipt');
  await expect(receipt).toBeVisible({ timeout: 10_000 });
  return receipt;
}

// Plan 6 worked examples.
const E1 = (s: Shop): Scan[] => [['2*8901000000019', s.p.salt], ['8901000000026', s.p.butter], ['3*8901000000033', s.p.biscuits]];
const E2 = (s: Shop): Scan[] => [['8901000000064', s.p.rice], ['8901000000057', s.p.detergent], ['0.750*SUG1', s.p.sugar]];
const E6 = (s: Shop): Scan[] => [['1.234*SUG1', s.p.sugar]];
const E8 = (s: Shop): Scan[] => [['8901000000026', s.p.butter], ['8901000000033', s.p.biscuits], ['8901000000057', s.p.detergent]];
const E1_HSN = [['2501', '5%', '47.62', '1.19', '1.19'], ['0405', '12%', '50.00', '3.00', '3.00'], ['1905', '18%', '76.27', '6.87', '6.86']];
const E2_HSN = [['1006', '5%', '380.00', '9.50', '9.50'], ['1701', '5%', '29.86', '0.75', '0.74'], ['3402', '18%', '104.66', '9.42', '9.42']];

// The receipt read as text: header lines, table rows, column heads and the totals block (label, amount).
const lines = (loc: Locator) => loc.evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.trim()));
const head = (r: Locator) => lines(r.locator('.retail-receipt-head > div'));
const cells = (rows: Locator) => rows.evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td as HTMLElement).innerText.trim().split('\n')[0])));
const itemTable = (r: Locator) => r.getByRole('table').first();
const items = (r: Locator) => cells(itemTable(r).locator('tbody tr'));
const hsnTable = (r: Locator, name = 'GST by HSN code') => r.getByRole('table', { name });
const hsnRows = (r: Locator, name?: string) => cells(hsnTable(r, name).locator('tbody tr'));
const totals = (r: Locator) => r.locator('.retail-receipt-totals > div').evaluateAll((divs) =>
  divs.map((d) => [d.querySelector('dt')?.textContent?.trim() ?? '', d.querySelector('dd')?.textContent?.trim() ?? '']));
// "Bill no. INV/26-27/7 · 15 Dec 2026, 6:30 pm" (en-IN date in every language).
const DATE = String.raw`\d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2}[\s ](am|pm)`;
// GAP02b: the number carries the outlet's prefix and the financial year, like INV/26-27/7; group 1 is the count.
const billLine = (prefix: string) => new RegExp(`^${prefix} INV/\\d{2}-\\d{2}/(\\d+) · ${DATE}$`);

async function cashierCounter(page: Page, shop: Shop) {
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
}

test('GPRT-01 shop details at the top of the bill', async ({ page }) => {
  const shop = await groceryShop('GE2E Prt');
  await cashierCounter(page, shop);
  const receipt = await payBill(page, E1(shop), { cash: 196 });

  // Top to bottom, centred: shop (large, bold), outlet (differs from the business name), address, header, phone, GSTIN,
  // TAX INVOICE and the bill number with the en-IN date and time.
  const top = await head(receipt);
  expect(top.slice(0, 7)).toEqual([shop.name, 'Main', STORE.address, STORE.receiptHeader, `Phone ${STORE.phone}`, `GSTIN ${STORE.gstin}`, 'TAX INVOICE']);
  expect(top[7]).toMatch(billLine('Bill no\\.'));
  expect(top).toHaveLength(8);
  await expect(receipt.locator('.retail-receipt-head')).toHaveCSS('text-align', 'center');
  await expect(receipt.getByText(shop.name, { exact: true })).toHaveCSS('font-weight', '700');
  // "3 items" counts lines, not the 6 units.
  expect((await totals(receipt))[0]).toEqual(['3 items', '₹196.00']);
  await expect(page.getByRole('region', { name: 'Last bill' })).toContainText(/Bill \d+ paid: ₹196\.00/);
});

test('GPRT-02 GPRT-03 item lines in scan order, totals and the payment block', async ({ page }) => {
  const shop = await groceryShop('GE2E Prt', { discounts: true });
  await ok(await changeProduct(shop.api, shop.p.sugar, { localName: 'ખાંડ' }));
  await cashierCounter(page, shop);
  const receipt = await payBill(page, E2(shop), { discount: shop.d.senior, cash: 300, upi: 300 });

  // GPRT-02: columns, lines in scan order (Rice first); packs without decimals, kg with 3; local name under the name.
  expect(await lines(itemTable(receipt).locator('thead th'))).toEqual(['Item', 'Qty', 'MRP', 'Rate', 'Amount']);
  expect(await items(receipt)).toEqual([
    ['Rice 5 kg', '1', '450.00', '420.00', '420.00'],
    ['Detergent 1 kg', '1', '140.00', '130.00', '130.00'],
    ['Sugar loose', '0.750', '44.00', '44.00', '33.00'],
  ]);
  await expect(itemTable(receipt).locator('tbody tr').nth(2).locator('td').first()).toContainText('ખાંડ');

  // GPRT-03: lines counted, discount by name, round off, total (bold, larger), cash, UPI and change.
  expect(await totals(receipt)).toEqual([
    ['3 items', '₹583.00'], ['Discount Senior citizen', '-₹29.15'], ['Round off', '₹0.15'], ['Total', '₹554.00'],
    ['Cash', '₹300.00'], ['UPI', '₹300.00'], ['Change', '₹46.00'],
  ]);
  const net = receipt.locator('.retail-receipt-net');
  await expect(net).toHaveCSS('font-weight', '700');
  const size = (loc: Locator) => loc.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(await size(net)).toBeGreaterThan(await size(receipt.locator('.retail-receipt-totals > div').first()));
});

test('GPRT-04 "You saved" against MRP, only when there is a saving', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Prt', { discounts: true });
  await cashierCounter(page, shop);
  const next = () => page.getByRole('button', { name: 'Next customer' }).click();

  // 1. Bill E2: a boxed line.
  let receipt = await payBill(page, E2(shop), { discount: shop.d.senior, cash: 554 });
  const saved = receipt.getByTestId('retail-saved');
  await expect(saved).toHaveText('You saved ₹69.00 on MRP ₹623.00');
  await expect(saved).toHaveCSS('border-top-style', 'solid');
  await next();
  // 2. Biscuits at MRP: no box.
  receipt = await payBill(page, [['8901000000033', shop.p.biscuits]], { cash: 30 });
  await expect(receipt.getByTestId('retail-saved')).toHaveCount(0);
  await next();
  // 3. Bill E6: the saving comes only from the round off (plan: see spec gaps).
  receipt = await payBill(page, E6(shop), { cash: 54 });
  await expect(receipt.getByTestId('retail-saved')).toHaveText('You saved ₹0.30 on MRP ₹54.30');
});

test('GPRT-05 GST by HSN code table, sorted by rate then HSN, dash for no HSN', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await groceryShop('GE2E Prt', { discounts: true, products: ['butter', 'biscuits', 'detergent', 'rice', 'papad'] });
  await cashierCounter(page, shop);

  // 1. Bill E8 (Staff 10%): three rows, no totals row.
  let receipt = await payBill(page, E8(shop), { discount: shop.d.staff, cash: 194 });
  expect(await lines(hsnTable(receipt).locator('thead th'))).toEqual(['HSN', 'GST', 'Taxable', 'CGST', 'SGST']);
  expect(await hsnRows(receipt)).toEqual([
    ['0405', '12%', '45.00', '2.70', '2.70'], ['1905', '18%', '22.88', '2.06', '2.06'], ['3402', '18%', '99.15', '8.93', '8.92'],
  ]);
  await expect(hsnTable(receipt).locator('tfoot')).toHaveCount(0);
  await page.getByRole('button', { name: 'Next customer' }).click();

  // 2. Papad local (no HSN) and Rice 5 kg: the no-HSN row prints "-".
  receipt = await payBill(page, [['Papad local', shop.p.papad], ['8901000000064', shop.p.rice]], { cash: 440 });
  const rows = await hsnRows(receipt);
  expect(rows.map((r) => r[0]).sort()).toEqual(['-', '1006']);
  expect(rows.every((r) => r[1] === '5%')).toBe(true);
});

test('GPRT-06 empty parts are left out of the bill (neg)', async ({ page }) => {
  const shop = await groceryShop('GE2E Prt', { products: ['biscuits'] });
  // Owner clears phone, GSTIN, header and footer. The plan's expected top lists no address, so the address is cleared
  // too, and the outlet gets the business name so no outlet line prints.
  await ok(await putStore(shop.api, { outletName: shop.name, address: '', phone: '', gstin: '', receiptHeader: '', receiptFooter: '' }));
  await cashierCounter(page, shop);
  const receipt = await payBill(page, [['8901000000033', shop.p.biscuits]], { cash: 30 });

  const top = await head(receipt);
  expect(top).toHaveLength(3);
  expect(top.slice(0, 2)).toEqual([shop.name, 'TAX INVOICE']);
  expect(top[2]).toMatch(billLine('Bill no\\.'));
  await expect(receipt).not.toContainText('Phone');
  await expect(receipt).not.toContainText('GSTIN');
  await expect(receipt.locator('.retail-receipt-foot')).toHaveCount(0);
  const labels = (await totals(receipt)).map((t) => t[0]);
  for (const gone of ['Round off', 'UPI', 'Change']) expect(labels).not.toContain(gone);
  expect(labels.some((l) => l.startsWith('Discount'))).toBe(false);
  expect(await totals(receipt)).toContainEqual(['Total', '₹30.00']);
  expect(await totals(receipt)).toContainEqual(['Cash', '₹30.00']);
  await expect(receipt.getByTestId('retail-saved')).toHaveCount(0);
  expect((await hsnRows(receipt)).map((r) => r[0])).toEqual(['1905']);
});

test('GPRT-07 negative round off prints with a clear minus sign', async ({ page }) => {
  const shop = await groceryShop('GE2E Prt', { products: ['sugar'] });
  await cashierCounter(page, shop);
  const receipt = await payBill(page, E6(shop), { cash: 54 });

  expect(await items(receipt)).toEqual([['Sugar loose', '1.234', '44.00', '44.00', '54.30']]);
  const block = await totals(receipt);
  const roundOff = block.find((t) => t[0] === 'Round off');
  expect(roundOff?.[1]).toMatch(/^(-₹0\.30|₹-0\.30)$/);
  expect(block).toContainEqual(['Total', '₹54.00']);
  expect(await hsnRows(receipt)).toEqual([['1701', '5%', '51.71', '1.30', '1.29']]);
});

test('GPRT-08 Print bill prints only the bill at 72 mm; other pages print normally', async ({ page }) => {
  const shop = await groceryShop('GE2E Prt');
  // Stub the print window: record the body class at the moment of printing.
  await page.addInitScript(() => {
    const w = window as unknown as { __prints: string[] };
    w.__prints = [];
    window.print = () => { w.__prints.push(document.body.className); };
  });
  await cashierCounter(page, shop);
  const receipt = await payBill(page, E1(shop), { cash: 196 });
  const prints = () => page.evaluate(() => (window as unknown as { __prints: string[] }).__prints);
  const number = billLine('Bill no\\.').exec((await head(receipt))[7])?.[1];

  // 1. Print bill: the print window opens while the bill-only rule is on, and the rule is off again afterwards.
  await page.getByRole('button', { name: 'Print bill' }).click();
  await expect.poll(prints).toHaveLength(1);
  expect((await prints())[0]).toContain('retail-printing');
  await expect(page.locator('body')).not.toHaveClass(/retail-printing/);

  // The print layout: only the bill, black on white, monospace, about 72 mm wide, at the top left.
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.body.classList.add('retail-printing'));
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Print bill' })).toBeHidden();
  await expect(receipt).toBeVisible();
  await expect(receipt).toHaveCSS('position', 'absolute');
  await expect(receipt).toHaveCSS('left', '0px');
  await expect(receipt).toHaveCSS('top', '0px');
  await expect(receipt).toHaveCSS('font-family', /monospace/);
  await expect(receipt).toHaveCSS('color', 'rgb(0, 0, 0)');
  await expect(receipt).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const width = (await receipt.boundingBox())?.width ?? 0;
  expect(width).toBeGreaterThan(262); // 72 mm = 272 px at 96 dpi
  expect(width).toBeLessThan(282);
  await page.evaluate(() => document.body.classList.remove('retail-printing'));
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeVisible();
  await page.emulateMedia({ media: 'screen' });

  // 2. Print bill again prints the same bill; Next customer removes the "Last bill" panel.
  await page.getByRole('button', { name: 'Print bill' }).click();
  await expect.poll(prints).toHaveLength(2);
  expect(billLine('Bill no\\.').exec((await head(receipt))[7])?.[1]).toBe(number);
  await page.getByRole('button', { name: 'Next customer' }).click();
  await expect(page.getByRole('region', { name: 'Last bill' })).toHaveCount(0);

  // 3. Another page prints normally: nothing is hidden there.
  await page.goto('/expenses');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('body')).not.toHaveClass(/retail-printing/);
  await expect(page.getByRole('heading').first()).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
});

test('GPRT-09 a reprint matches the original after a price change', async ({ page }) => {
  const shop = await groceryShop('GE2E Prt');
  await page.addInitScript(() => { window.print = () => undefined; });
  await cashierCounter(page, shop);
  const receipt = await payBill(page, E1(shop), { cash: 196 });
  const number = (await head(receipt))[7];

  // Owner changes Salt 1 kg to MRP 30, selling price 26; the cashier prints the bill again.
  await ok(await changeProduct(shop.api, shop.p.salt, { mrp: 30, sellingPrice: 26 }));
  await page.getByRole('button', { name: 'Print bill' }).click();
  expect((await items(receipt))[0]).toEqual(['Salt 1 kg', '2', '28.00', '25.00', '50.00']);
  expect(await totals(receipt)).toContainEqual(['Total', '₹196.00']);
  await expect(receipt.getByTestId('retail-saved')).toHaveText('You saved ₹8.00 on MRP ₹204.00');
  expect(await hsnRows(receipt)).toEqual(E1_HSN);
  expect((await head(receipt))[7]).toBe(number);
});

test('GPRT-10 the bill in Gujarati and Hindi', async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await groceryShop('GE2E Prt', { discounts: true });
  await cashierCounter(page, shop);
  const amounts = ['₹583.00', '-₹29.15', '₹0.15', '₹554.00', '₹300.00', '₹300.00', '₹46.00'];
  const inLanguage = async (lang: string) => {
    await page.evaluate((l) => localStorage.setItem('pos.lang', l), lang);
    await page.reload();
    await expect(scanBox(page)).toBeVisible({ timeout: 10_000 });
    return payBill(page, E2(shop), { discount: shop.d.senior, cash: 300, upi: 300 });
  };

  let receipt = await inLanguage('gu');
  let top = await head(receipt);
  expect(top).toContain('ટેક્સ ઇન્વોઇસ');
  expect(top[top.length - 1]).toMatch(billLine('બિલ નં\\.'));
  expect(await lines(itemTable(receipt).locator('thead th'))).toEqual(['વસ્તુ', 'જથ્થો', 'MRP', 'ભાવ', 'રકમ']);
  expect(await totals(receipt)).toEqual(
    ['3 વસ્તુ', 'છૂટ Senior citizen', 'રાઉન્ડ ઓફ', 'કુલ', 'રોકડ', 'UPI', 'પરત'].map((label, i) => [label, amounts[i]]));
  await expect(receipt.getByTestId('retail-saved')).toHaveText('તમે MRP ₹623.00 પર ₹69.00 બચાવ્યા');
  expect(await lines(hsnTable(receipt, 'HSN કોડ મુજબ GST').locator('thead th'))).toEqual(['HSN', 'GST', 'કરપાત્ર', 'CGST', 'SGST']);
  expect(await hsnRows(receipt, 'HSN કોડ મુજબ GST')).toEqual(E2_HSN);

  receipt = await inLanguage('hi');
  top = await head(receipt);
  expect(top).toContain('टैक्स इनवॉइस');
  expect(top[top.length - 1]).toMatch(billLine('बिल नं\\.'));
  await expect(receipt.getByTestId('retail-saved')).toHaveText('आपने MRP ₹623.00 पर ₹69.00 बचाए');
  expect((await totals(receipt)).map((t) => t[1])).toEqual(amounts);
  expect(await hsnRows(receipt, 'HSN कोड के अनुसार GST')).toEqual(E2_HSN);
});

test('GPRT-11 each business prints its own details (neg)', async ({ page }) => {
  // Test Kirana has the plan's store details; Other Kirana has only its own address, no GSTIN.
  await groceryShop('GE2E Prt Kirana');
  const other = await groceryShop('GE2E Prt Other', { store: false, products: ['salt'] });
  await ok(await putStore(other.api, { outletName: other.name, address: 'Market Road, Anand' }));
  await cashierCounter(page, other);
  const receipt = await payBill(page, [['8901000000019', other.p.salt]], { cash: 25 });

  const top = await head(receipt);
  expect(top.slice(0, 2)).toEqual([other.name, 'Market Road, Anand']);
  expect(top.some((l) => l.startsWith('GSTIN'))).toBe(false);
  await expect(receipt).not.toContainText(STORE.address);
  await expect(receipt).not.toContainText(STORE.gstin);

  // A waiter cannot load the shop details (API, neg).
  const waiter = await addStaff(other.api, 'waiter', `${other.name} waiter`);
  const waiterApi = await apiAs(waiter.email, waiter.password);
  expect((await waiterApi.get('/api/retail/store')).status()).toBe(403);
  // The owner's own read shows Other Kirana's details only.
  expect(await ok(await other.api.get('/api/retail/store'))).toMatchObject({ shopName: other.name, address: 'Market Road, Anand', gstin: null });
});
