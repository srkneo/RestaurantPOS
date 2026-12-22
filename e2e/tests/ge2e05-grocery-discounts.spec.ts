import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { OWNER_PASSWORD, ok, pageAs, signIn } from './support/pos';
import { newBusiness } from './support/biz';
import {
  DISCOUNTS, addDiscount, groceryShop, openCounter, qtyOf, rs, scan, staffOf, total, type Discount, type Shop,
} from './support/grocery';

// GE2E05 (Mahesh, 15 Dec 2026): grocery test plan section 5 (GDSC-01 to GDSC-13).
// Screen: Products & stock > Grocery discounts (/retail/discounts, RTL05a) and the Shop discount picker on the counter (RTL04b).
// Discounts of this section: Senior citizen 5% (largest ₹50), Damaged pack 10% (no limit), Regular customer 7.5% (largest ₹20).

const SALT = '8901000000019';
const BUTTER = '8901000000026';
const DETERGENT = '8901000000057';
const RICE = '8901000000064';

// A grocery shop with the products and, unless bare, the three discounts of this section.
async function dscShop(bare = false): Promise<Shop> {
  const shop = await groceryShop('GE2E Dsc');
  if (!bare) {
    for (const key of ['senior', 'damaged', 'regular'] as const) shop.d[key] = await addDiscount(shop.api, DISCOUNTS[key]);
  }
  return shop;
}
async function setDiscount(api: APIRequestContext, d: Discount, patch: Partial<Discount>) {
  return ok(await api.put(`/api/retail/discounts/${d.id}`, { data: { name: d.name, percent: d.percent, maxAmount: d.maxAmount, isActive: d.isActive, ...patch } }));
}
async function discountsScreen(page: Page, email: string, password = OWNER_PASSWORD) {
  await signIn(page, email, password);
  await page.goto('/retail/discounts');
}
const row = (page: Page, name: string) => page.locator('tbody tr', { hasText: name });
const dialog = (page: Page) => page.getByRole('dialog');
async function fillForm(page: Page, f: { name?: string; percent?: string; max?: string }) {
  if (f.name !== undefined) await page.getByLabel('Discount name').fill(f.name);
  if (f.percent !== undefined) await page.getByLabel('Discount (%)').fill(f.percent);
  if (f.max !== undefined) await page.getByLabel('Largest discount (₹)').fill(f.max);
}
async function saveDiscount(page: Page, name: string) {
  await page.getByRole('button', { name: 'Save discount' }).click();
  await expect(page.getByText(`${name} saved.`).last()).toBeVisible({ timeout: 10_000 });
}
const picker = (page: Page) => page.getByLabel('Shop discount');
// The counter with Salt 1 kg and Butter 100 g scanned (₹81.00).
async function saltAndButter(page: Page) {
  await scan(page, SALT);
  await expect(qtyOf(page, 'Salt 1 kg')).toHaveValue('1');
  await scan(page, BUTTER);
  await expect(qtyOf(page, 'Butter 100 g')).toHaveValue('1');
  await expect(total(page)).toHaveText(rs(81));
}
const panel = (page: Page, label: string) =>
  page.getByRole('complementary', { name: 'Bill total' }).locator('dl > div', { has: page.getByText(label, { exact: true }) }).locator('dd');

test('GDSC-01 the discount list starts empty with its hint and Add discount', async ({ page }) => {
  const shop = await dscShop(true);
  await signIn(page, shop.email, OWNER_PASSWORD);
  // Products & stock > Grocery discounts.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Products & stock' }).click();
  await page.getByRole('link', { name: 'Grocery discounts' }).click();
  await expect(page).toHaveURL(/\/retail\/discounts$/);
  await expect(page.getByRole('heading', { name: 'Grocery discounts' })).toBeVisible();
  await expect(page.getByText('Cashiers pick one of these at the counter. They cannot type their own discount.')).toBeVisible();
  await expect(page.getByText('No discounts yet. Add the ones your cashiers may give, like Senior citizen 5%.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add discount' })).toBeVisible();
});

test('GDSC-02 GDSC-03 add discounts with and without a limit, rows sorted by percent', async ({ page }) => {
  const shop = await dscShop(true);
  await discountsScreen(page, shop.email);
  await page.getByRole('button', { name: 'Add discount' }).click();
  await expect(dialog(page)).toHaveAccessibleName('Add a discount');
  await expect(dialog(page).getByText('Leave empty for no limit.')).toBeVisible();
  await expect(page.getByLabel('Cashiers can use it')).toBeChecked();
  await fillForm(page, { name: 'Senior citizen', percent: '5', max: '50' });
  await saveDiscount(page, 'Senior citizen');
  const senior = row(page, 'Senior citizen');
  await expect(senior.locator('td')).toHaveText(['Senior citizen', '5%', '₹50.00', 'On', 'Change']);
  await expect(senior.getByRole('button', { name: 'Change Senior citizen' })).toBeVisible();

  // GDSC-03: no limit, and a decimal percent.
  await page.getByRole('button', { name: 'Add discount' }).click();
  await fillForm(page, { name: 'Damaged pack', percent: '10' });
  await saveDiscount(page, 'Damaged pack');
  await expect(row(page, 'Damaged pack').locator('td').nth(2)).toHaveText('No limit');
  await page.getByRole('button', { name: 'Add discount' }).click();
  await fillForm(page, { name: 'Regular customer', percent: '7.5', max: '20' });
  await saveDiscount(page, 'Regular customer');
  await expect(row(page, 'Regular customer').locator('td')).toHaveText(['Regular customer', '7.5%', '₹20.00', 'On', 'Change']);
  await expect(page.locator('tbody tr')).toHaveText([/^Senior citizen/, /^Regular customer/, /^Damaged pack/]);
});

test('GDSC-04 change a discount and change it back', async ({ page }) => {
  const shop = await dscShop();
  await discountsScreen(page, shop.email);
  await page.getByRole('button', { name: 'Change Senior citizen' }).click();
  await expect(dialog(page)).toHaveAccessibleName('Change discount');
  await expect(page.getByLabel('Discount name')).toHaveValue('Senior citizen');
  await expect(page.getByLabel('Discount (%)')).toHaveValue('5');
  await expect(page.getByLabel('Largest discount (₹)')).toHaveValue('50');
  await expect(page.getByLabel('Cashiers can use it')).toBeChecked();
  await fillForm(page, { max: '100' });
  await saveDiscount(page, 'Senior citizen');
  await expect(row(page, 'Senior citizen').locator('td').nth(2)).toHaveText('₹100.00');
  await page.getByRole('button', { name: 'Change Senior citizen' }).click();
  await fillForm(page, { max: '50' });
  await page.getByRole('button', { name: 'Save discount' }).click();
  await expect(row(page, 'Senior citizen').locator('td').nth(2)).toHaveText('₹50.00');
});

test('GDSC-05 a switched-off discount stays listed and leaves the counter until switched on', async ({ page, browser }) => {
  const shop = await dscShop();
  const cashier = await staffOf(shop, 'cashier');
  await discountsScreen(page, shop.email);
  await page.getByRole('button', { name: 'Change Damaged pack' }).click();
  await page.getByLabel('Cashiers can use it').uncheck();
  await saveDiscount(page, 'Damaged pack');
  await expect(row(page, 'Damaged pack').locator('td').nth(3)).toHaveText('Off');
  // Switching off is the only way to stop a discount: no delete button on any row.
  await expect(page.locator('tbody').getByRole('button', { name: /delete|remove/i })).toHaveCount(0);

  const counter = await (await browser.newContext()).newPage();
  await openCounter(counter, cashier.email, cashier.password);
  await expect(picker(counter).locator('option')).toHaveText(['No discount', 'Senior citizen (5% off)', 'Regular customer (7.5% off)']);

  await page.getByRole('button', { name: 'Change Damaged pack' }).click();
  await page.getByLabel('Cashiers can use it').check();
  await saveDiscount(page, 'Damaged pack');
  await counter.reload();
  await expect(picker(counter).locator('option')).toHaveText(['No discount', 'Senior citizen (5% off)', 'Regular customer (7.5% off)', 'Damaged pack (10% off)']);
  await counter.context().close();
});

test('GDSC-06 the discount form refuses wrong values (neg)', async ({ page }) => {
  const shop = await dscShop(true);
  await discountsScreen(page, shop.email);
  await page.getByRole('button', { name: 'Add discount' }).click();
  await fillForm(page, { name: 'Test' });
  const cases: Array<[{ name?: string; percent?: string; max?: string }, string]> = [
    [{ percent: 'ten' }, 'Type the discount and the limit in numbers.'],
    [{ percent: '' }, 'Type the discount and the limit in numbers.'],
    [{ percent: '0' }, 'A discount must be more than 0% and at most 90%.'],
    [{ percent: '95' }, 'A discount must be more than 0% and at most 90%.'],
    [{ percent: '90.01' }, 'A discount must be more than 0% and at most 90%.'],
    [{ percent: '5', max: '0' }, 'The largest discount must be more than ₹0, or empty.'],
    [{ max: '-5' }, 'The largest discount must be more than ₹0, or empty.'],
    [{ max: 'abc' }, 'Type the discount and the limit in numbers.'],
    [{ max: '', name: '' }, 'Enter a discount name of at most 60 characters.'],
  ];
  for (const [fields, message] of cases) {
    await fillForm(page, fields);
    await page.getByRole('button', { name: 'Save discount' }).click();
    await expect(dialog(page).getByRole('alert')).toHaveText(message);
    await expect(dialog(page)).toBeVisible();
  }
  // 10: the name box stops at 60 characters.
  await page.getByLabel('Discount name').pressSequentially('N'.repeat(61));
  await expect(page.getByLabel('Discount name')).toHaveValue('N'.repeat(60));
  expect(await ok(await shop.api.get('/api/retail/discounts?all=true'))).toEqual([]);
});

test('GDSC-07 90% and 0.5% are allowed; the row ends switched off', async ({ page }) => {
  const shop = await dscShop(true);
  await discountsScreen(page, shop.email);
  await page.getByRole('button', { name: 'Add discount' }).click();
  await fillForm(page, { name: 'Festival', percent: '90' });
  await saveDiscount(page, 'Festival');
  await expect(row(page, 'Festival').locator('td').nth(1)).toHaveText('90%');
  await page.getByRole('button', { name: 'Change Festival' }).click();
  await fillForm(page, { percent: '0.5' });
  await saveDiscount(page, 'Festival');
  await page.getByRole('button', { name: 'Change Festival' }).click();
  await page.getByLabel('Cashiers can use it').uncheck();
  await page.getByRole('button', { name: 'Save discount' }).click();
  await expect(row(page, 'Festival').locator('td')).toHaveText(['Festival', '0.5%', 'No limit', 'Off', 'Change']);
});

test('GDSC-08 managers manage discounts; cashiers, other shops and non-grocery shops cannot (neg)', async ({ browser }) => {
  test.setTimeout(120_000);
  const shop = await dscShop();
  shop.d.festival = await addDiscount(shop.api, DISCOUNTS.festival);
  const manager = await staffOf(shop, 'manager');
  const cashier = await staffOf(shop, 'cashier');

  // 1: the manager sees every row, also the ones switched off, and saves a change.
  const mgr = await pageAs(browser, manager.email, manager.password);
  await mgr.goto('/retail/discounts');
  await expect(row(mgr, 'Festival').locator('td').nth(3)).toHaveText('Off');
  await expect(mgr.locator('tbody tr')).toHaveCount(4);
  await mgr.getByRole('button', { name: 'Change Regular customer' }).click();
  await fillForm(mgr, { percent: '8' });
  await saveDiscount(mgr, 'Regular customer');
  await expect(row(mgr, 'Regular customer').locator('td').nth(1)).toHaveText('8%');
  await mgr.getByRole('button', { name: 'Change Regular customer' }).click();
  await fillForm(mgr, { percent: '7.5' });
  await saveDiscount(mgr, 'Regular customer');
  await mgr.context().close();

  // 2: the cashier has no menu item, and the address does not open the screen.
  const csh = await pageAs(browser, cashier.email, cashier.password);
  const menu = csh.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Products & stock' });
  if (await menu.count()) await menu.click();
  await expect(csh.getByRole('link', { name: 'Grocery discounts' })).toHaveCount(0);
  await csh.goto('/retail/discounts');
  await expect(csh.getByText('Senior citizen')).toHaveCount(0);
  await expect(csh.getByRole('button', { name: 'Add discount' })).toHaveCount(0);
  await csh.context().close();

  // 3: another grocery business does not see these discounts.
  const other = await dscShop(true);
  const oth = await pageAs(browser, other.email, OWNER_PASSWORD);
  await oth.goto('/retail/discounts');
  await expect(oth.getByText('No discounts yet. Add the ones your cashiers may give, like Senior citizen 5%.')).toBeVisible();
  await expect(oth.getByText('Regular customer')).toHaveCount(0);
  await oth.context().close();

  // 4: a business without grocery billing.
  const rest = await newBusiness('GE2E Dsc Rest', { type: 'restaurant' });
  const rp = await pageAs(browser, rest.email, OWNER_PASSWORD);
  await rp.goto('/retail/discounts');
  await expect(rp.getByText('Grocery billing is not switched on for this shop.')).toBeVisible({ timeout: 10_000 });
  await expect(rp.getByRole('button', { name: 'Add discount' })).toHaveCount(0);
  await rp.context().close();
});

test('GDSC-09 cashier picks a discount; no PIN, and the next bill starts without it', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await dscShop();
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  await saltAndButter(page);
  await picker(page).selectOption({ label: 'Senior citizen (5% off)' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(panel(page, 'Discount')).toHaveText('-₹4.05');
  await expect(panel(page, 'Round off')).toHaveText('₹0.05');
  await expect(total(page)).toHaveText('₹77.00');
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹9.00');
  await page.getByRole('button', { name: 'Take payment' }).click();
  const pay = page.getByRole('dialog', { name: 'Take ₹77.00' });
  await pay.getByRole('button', { name: 'All cash' }).click();
  await pay.getByRole('button', { name: 'Save bill' }).click();
  const receipt = page.getByTestId('retail-receipt');
  await expect(receipt.locator('dl > div', { hasText: 'Discount Senior citizen' })).toContainText('-₹4.05');
  await expect(receipt.locator('dl > div', { has: page.getByText('Total', { exact: true }) })).toContainText('₹77.00');
  await expect(picker(page)).toHaveValue('');
  await expect(picker(page).locator('option:checked')).toHaveText('No discount');
});

test('GDSC-10 the largest amount caps the discount; No discount takes it off', async ({ page }) => {
  const shop = await dscShop();
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  await scan(page, DETERGENT);
  await expect(qtyOf(page, 'Detergent 1 kg')).toHaveValue('1');
  await scan(page, RICE);
  await expect(total(page)).toHaveText('₹550.00');
  await picker(page).selectOption({ label: 'Regular customer (7.5% off)' });
  // 7.5% would be ₹41.25; the limit is ₹20.
  await expect(panel(page, 'Discount')).toHaveText('-₹20.00');
  await expect(total(page)).toHaveText('₹530.00');
  await expect(page.getByTestId('retail-saving')).toHaveText('Customer saves ₹60.00');
  await picker(page).selectOption({ label: 'No discount' });
  await expect(panel(page, 'Discount')).toHaveCount(0);
  await expect(total(page)).toHaveText('₹550.00');
});

test('GDSC-11 the cashier can only pick, never type, a discount', { tag: '@grocery-smoke' }, async ({ page }) => {
  const shop = await dscShop();
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  await saltAndButter(page);
  await expect(picker(page).locator('option')).toHaveText(['No discount', 'Senior citizen (5% off)', 'Regular customer (7.5% off)', 'Damaged pack (10% off)']);
  // The only text box on the counter is the scan box; the payment window has only Cash and UPI.
  // GAP01b: the counter has two text boxes, the scan box and the held bill's name.
  // GROCUI5: the scan box opens a list of matching products, so for a screen reader it is a combobox.
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('combobox', { name: 'Scan barcode or type code or name' })).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('textbox', { name: 'Name for held bill (optional)' })).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('textbox', { name: /discount|%|amount/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Take payment' }).click();
  const pay = page.getByRole('dialog', { name: 'Take ₹81.00' });
  await expect(pay.getByRole('textbox')).toHaveCount(2);
  await expect(pay.getByLabel('Cash', { exact: true })).toBeVisible();
  await expect(pay.getByLabel('UPI', { exact: true })).toBeVisible();
  await expect(pay.getByRole('spinbutton')).toHaveCount(0);
  await expect(pay.getByLabel(/discount/i)).toHaveCount(0);

  // 2: the owner switches every discount off.
  for (const d of Object.values(shop.d)) await setDiscount(shop.api, d, { isActive: false });
  await page.reload();
  await expect(picker(page).locator('option')).toHaveText(['No discount']);
  await expect(picker(page)).toBeDisabled();
});

test('GDSC-12 a discount switched off during the bill is refused at payment (neg)', async ({ page }) => {
  const shop = await dscShop();
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  await saltAndButter(page);
  await picker(page).selectOption({ label: 'Senior citizen (5% off)' });
  await expect(total(page)).toHaveText('₹77.00');
  await setDiscount(shop.api, shop.d.senior, { isActive: false });

  // GAP01b: the counter checks the bill before the pay window opens; the switched-off discount leaves the list.
  await page.getByRole('button', { name: 'Take payment' }).click();
  await expect(page.getByRole('alert')).toHaveText('This discount is not available. Ask the owner.');
  await expect(page.getByRole('dialog', { name: /^Take ₹/ })).toHaveCount(0);
  await expect(page.getByTestId('retail-receipt')).toHaveCount(0);
  await expect(picker(page).locator('option:checked')).toHaveText('No discount');
  await expect(picker(page).locator('option', { hasText: 'Senior citizen' })).toHaveCount(0);
  await expect(total(page)).toHaveText('₹81.00');

  await page.getByRole('button', { name: 'Take payment' }).click();
  const again = page.getByRole('dialog', { name: 'Take ₹81.00' });
  await again.getByRole('button', { name: 'All cash' }).click();
  await again.getByRole('button', { name: 'Save bill' }).click();
  // Bill 1: the refused try saved nothing and used no number.
  await expect(page.getByRole('region', { name: 'Last bill' })).toContainText('Bill 1 paid: ₹81.00');
  await setDiscount(shop.api, shop.d.senior, { isActive: true });
});

test('GDSC-13 a held bill keeps its discount when it is opened again', async ({ page }) => {
  const shop = await dscShop();
  const cashier = await staffOf(shop, 'cashier');
  await openCounter(page, cashier.email, cashier.password);
  await saltAndButter(page);
  await picker(page).selectOption({ label: 'Senior citizen (5% off)' });
  await expect(total(page)).toHaveText('₹77.00');
  await page.getByRole('button', { name: 'Hold bill' }).click();
  await expect(page.getByText('Bill held as Held bill 1.')).toBeVisible();
  await page.getByRole('button', { name: 'Held bills (1)' }).click();
  const held = page.getByRole('dialog', { name: 'Held bills' }).locator('li');
  await expect(held).toContainText('Held bill 1: 2 items, ₹77.00');
  await held.getByRole('button', { name: 'Open' }).click();
  // GAP01a: the held bill opens with its discount.
  await expect(picker(page).locator('option:checked')).toHaveText('Senior citizen (5% off)');
  await expect(total(page)).toHaveText('₹77.00');
});
