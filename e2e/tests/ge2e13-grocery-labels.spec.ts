import { test, expect, type Locator, type Page } from '@playwright/test';
import { OWNER_PASSWORD, ok, signIn } from './support/pos';
import { addProduct, changeProduct, groceryShop, openCounter, rs, scan, staffOf, total, type Shop } from './support/grocery';

// GE2E13 (Mahesh, 15 Dec 2026): grocery test plan section 13 (GLBL-01 to GLBL-16), shelf price labels (RTL10).

let shop: Shop;

// One shop for the checks that only read: the plan's six products plus three made here for GLBL-05 and GLBL-06.
test.beforeAll(async () => {
  test.setTimeout(120_000);
  shop = await groceryShop('GE2E Lbl');
  await addProduct(shop.api, { name: 'Groundnut oil loose', barcodes: [], mrp: 180, sellingPrice: 170, gstRate: 5, hsn: '1508', unit: 'litre' });
  // RTL01 refuses 13 digits with a wrong check digit (e.g. 8901000000010), so the not-EAN case uses an in-house code.
  await addProduct(shop.api, { name: 'House masala 100 g', barcodes: ['KIR-1001'], mrp: 40, sellingPrice: 40, gstRate: 5, hsn: '0910', unit: 'pack' });
  await addProduct(shop.api, { name: 'Fresh ginger pack', barcodes: [], mrp: 15, sellingPrice: 15, gstRate: 5, hsn: '0910', unit: 'pack' });
});

// Plan section 13 table: big price, MRP line (struck when there is a saving), saving, barcode.
const FIGURES = [
  { find: 'Salt', name: 'Salt 1 kg', price: '₹25.00', mrp: 'MRP ₹28.00', save: 'Save ₹3.00', bars: '8901000000019' },
  { find: 'Butter', name: 'Butter 100 g', price: '₹56.00', mrp: 'MRP ₹58.00', save: 'Save ₹2.00', bars: '8901000000026' },
  { find: 'Biscuits', name: 'Biscuits 250 g', price: '₹30.00', mrp: 'MRP ₹30.00', save: null, bars: '8901000000033' },
  { find: 'Detergent', name: 'Detergent 1 kg', price: '₹130.00', mrp: 'MRP ₹140.00', save: 'Save ₹10.00', bars: '8901000000057' },
  { find: 'Rice', name: 'Rice 5 kg', price: '₹420.00', mrp: 'MRP ₹450.00', save: 'Save ₹30.00', bars: '8901000000064' },
];

const labels = (page: Page) => page.getByTestId('retail-label');
const printButton = (page: Page) => page.getByRole('button', { name: 'Print labels' });
const copiesOf = (page: Page, name: string) => page.getByLabel(`Labels for ${name}`);

async function openLabels(page: Page, email = shop.email, password = OWNER_PASSWORD) {
  await signIn(page, email, password);
  await page.goto('/retail/labels');
  await expect(page.getByRole('heading', { name: 'Shelf price labels' })).toBeVisible({ timeout: 10_000 });
}

// Products & stock ▾ → Shelf labels.
async function openFromMenu(page: Page) {
  await page.getByRole('button', { name: 'Products & stock' }).click();
  await page.getByRole('link', { name: 'Shelf labels', exact: true }).click();
  await expect(page).toHaveURL(/\/retail\/labels$/);
  await expect(page.getByRole('heading', { name: 'Shelf price labels' })).toBeVisible({ timeout: 10_000 });
}

async function find(page: Page, text: string) {
  await page.getByLabel('Product name or code').fill(text);
  await page.getByRole('button', { name: 'Find', exact: true }).click();
}

async function findAndAdd(page: Page, text: string, name: string, times = 1) {
  await find(page, text);
  const add = page.getByRole('button', { name: `Add ${name} to the labels` });
  for (let i = 0; i < times; i++) await add.click();
}

// One label as the plan's table says.
async function expectLabel(label: Locator, f: (typeof FIGURES)[number]) {
  await expect(label.locator('.retail-label-name')).toHaveText(f.name);
  await expect(label.locator('.retail-label-price')).toHaveText(f.price);
  await expect(label).toContainText(f.mrp);
  if (f.save) {
    await expect(label.locator('s')).toHaveText(f.mrp);
    await expect(label.locator('.retail-label-save')).toHaveText(f.save);
  } else {
    await expect(label.locator('s')).toHaveCount(0);
    await expect(label).not.toContainText('Save');
  }
  const bars = label.getByRole('img', { name: `Barcode ${f.bars}` });
  await expect(bars).toBeVisible();
  await expect(bars).toContainText(f.bars);
}

// Reads the drawn EAN-13 back from the bars (what a scanner does), so the label really carries the product's code.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((code) => code.replace(/./g, (c) => (c === '0' ? '1' : '0')));
const G = R.map((code) => code.split('').reverse().join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
async function readBars(bars: Locator): Promise<string> {
  const runs: number[][] = await bars.locator('rect').evaluateAll((rects) => rects.map((r) => [Number(r.getAttribute('x')), Number(r.getAttribute('width'))]));
  const start = Math.min(...runs.map(([x]) => x));
  const modules = Array<string>(95).fill('0');
  for (const [x, width] of runs) for (let i = 0; i < width; i++) modules[x - start + i] = '1';
  const m = modules.join('');
  expect(m.slice(0, 3) + m.slice(45, 50) + m.slice(92)).toBe('10101010101');
  let parity = '';
  let digits = '';
  for (let i = 0; i < 6; i++) {
    const part = m.slice(3 + 7 * i, 10 + 7 * i);
    if (L.includes(part)) { parity += 'L'; digits += L.indexOf(part); } else { parity += 'G'; digits += G.indexOf(part); }
  }
  for (let i = 0; i < 6; i++) digits += R.indexOf(m.slice(50 + 7 * i, 57 + 7 * i));
  return PARITY.indexOf(parity) + digits;
}

test('GLBL-01 the labels screen opens from Products & stock, empty, with the small size and printing off', async ({ page }) => {
  await signIn(page, shop.email, OWNER_PASSWORD);
  await openFromMenu(page);
  await expect(page.getByText('Find products, say how many labels each needs, pick a size and print. Prices come from the product list.')).toBeVisible();
  await expect(page.getByLabel('Product name or code')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Find', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Labels to print' })).toBeVisible();
  await expect(page.getByText('Add products to print their labels.')).toBeVisible();
  await expect(page.getByLabel('Label size').locator('option:checked')).toHaveText('Small (38 × 25 mm)');
  await expect(printButton(page)).toBeDisabled();
  await expect(labels(page)).toHaveCount(0);
});

test('GLBL-02 find Salt and add one label: price, struck MRP, saving and barcode', { tag: '@grocery-smoke' }, async ({ page }) => {
  await openLabels(page);
  await find(page, 'Salt');
  // The result row: name and price, with Add.
  await expect(page.getByRole('listitem').filter({ hasText: 'Salt 1 kg' })).toContainText('Salt 1 kg ₹25.00');
  await page.getByRole('button', { name: 'Add Salt 1 kg to the labels' }).click();

  const row = page.getByRole('row').filter({ hasText: 'Salt 1 kg' });
  await expect(row).toHaveCount(1);
  await expect(copiesOf(page, 'Salt 1 kg')).toHaveValue('1');
  await expect(row.getByRole('button', { name: 'Remove Salt 1 kg' })).toBeVisible();

  await expect(labels(page)).toHaveCount(1);
  await expectLabel(labels(page).first(), FIGURES[0]);
  // The price is large and bold.
  const price = labels(page).first().locator('.retail-label-price');
  const [weight, priceSize, nameSize] = await price.evaluate((el) => {
    const name = el.parentElement!.querySelector('.retail-label-name')!;
    return [Number(getComputedStyle(el).fontWeight), parseFloat(getComputedStyle(el).fontSize), parseFloat(getComputedStyle(name).fontSize)];
  });
  expect(weight).toBeGreaterThanOrEqual(700);
  expect(priceSize).toBeGreaterThan(nameSize);
  await expect(printButton(page)).toBeEnabled();
});

test('GLBL-03 Add again makes 2 copies, typing 5 makes 5, still one row', async ({ page }) => {
  await openLabels(page);
  await findAndAdd(page, 'Salt', 'Salt 1 kg', 2);
  await expect(copiesOf(page, 'Salt 1 kg')).toHaveValue('2');
  await expect(labels(page)).toHaveCount(2);
  await expect(labels(page).nth(0)).toHaveText((await labels(page).nth(1).textContent())!);

  await copiesOf(page, 'Salt 1 kg').fill('5');
  await expect(labels(page)).toHaveCount(5);
  await expect(page.getByRole('row').filter({ hasText: 'Salt 1 kg' })).toHaveCount(1);
});

test('GLBL-04 price, MRP and saving for each product, in the order added', async ({ page }) => {
  await openLabels(page);
  for (const f of FIGURES) await findAndAdd(page, f.find, f.name);
  await expect(labels(page)).toHaveCount(FIGURES.length);
  for (let i = 0; i < FIGURES.length; i++) await expectLabel(labels(page).nth(i), FIGURES[i]);
});

test('GLBL-05 loose goods show per kg (or per litre) and the short code as text', async ({ page }) => {
  await openLabels(page);
  await findAndAdd(page, 'Sugar', 'Sugar loose');
  const sugar = labels(page).first();
  await expect(sugar.locator('.retail-label-price')).toContainText('₹44.00');
  await expect(sugar.locator('.retail-label-unit')).toHaveText('per kg');
  await expect(sugar).toContainText('MRP ₹44.00');
  await expect(sugar.locator('s')).toHaveCount(0);
  await expect(sugar).not.toContainText('Save');
  await expect(sugar.locator('.retail-label-code')).toHaveText('SUG1');
  await expect(sugar.getByRole('img')).toHaveCount(0);

  await page.getByRole('button', { name: 'Remove Sugar loose' }).click();
  await findAndAdd(page, 'Groundnut', 'Groundnut oil loose');
  await expect(labels(page).first().locator('.retail-label-unit')).toHaveText('per litre');
});

test('GLBL-06 no bars for a code that is not a valid EAN-13; no code line without a code', async ({ page }) => {
  await openLabels(page);
  await findAndAdd(page, 'House masala', 'House masala 100 g');
  const masala = labels(page).first();
  await expect(masala.getByRole('img')).toHaveCount(0);
  await expect(masala.locator('.retail-label-code')).toHaveText('KIR-1001');

  await findAndAdd(page, 'Fresh ginger', 'Fresh ginger pack');
  const ginger = labels(page).nth(1);
  await expect(ginger.locator('.retail-label-name')).toHaveText('Fresh ginger pack');
  await expect(ginger.getByRole('img')).toHaveCount(0);
  await expect(ginger.locator('.retail-label-code')).toHaveCount(0);
});

test('GLBL-07 two label sizes; the sheet keeps its rows and counts', async ({ page }) => {
  await openLabels(page);
  await findAndAdd(page, 'Salt', 'Salt 1 kg', 2);
  const size = page.getByLabel('Label size');
  await expect(size.locator('option')).toHaveText(['Small (38 × 25 mm)', 'Shelf strip (60 × 30 mm)']);
  // The label's size on screen, within 2 px of the millimetres (96 px to the inch).
  const near = async (wide: number, high: number) => {
    const box = (await labels(page).first().boundingBox())!;
    expect(Math.abs(box.width - (wide * 96) / 25.4)).toBeLessThan(2);
    expect(Math.abs(box.height - (high * 96) / 25.4)).toBeLessThan(2);
  };

  await size.selectOption({ label: 'Shelf strip (60 × 30 mm)' });
  await near(60, 30);
  await expect(labels(page).first()).toHaveCSS('font-size', '10px');

  await size.selectOption({ label: 'Small (38 × 25 mm)' });
  await near(38, 25);
  await expect(labels(page).first()).toHaveCSS('font-size', '8px');
  await expect(copiesOf(page, 'Salt 1 kg')).toHaveValue('2');
  await expect(labels(page)).toHaveCount(2);
});

test('GLBL-08 Print labels opens the print window and prints only the 3 labels', async ({ page }) => {
  // The print dialog is stubbed: it records whether the print-only styles were on while it was open.
  await page.addInitScript(() => {
    const w = window as unknown as { printed: boolean[] };
    w.printed = [];
    window.print = () => { w.printed.push(document.body.classList.contains('retail-label-printing')); };
  });
  await openLabels(page);
  await findAndAdd(page, 'Salt', 'Salt 1 kg', 2);
  await findAndAdd(page, 'Rice', 'Rice 5 kg');
  await page.getByLabel('Label size').selectOption({ label: 'Shelf strip (60 × 30 mm)' });
  await printButton(page).click();
  expect(await page.evaluate(() => (window as unknown as { printed: boolean[] }).printed)).toEqual([true]);
  expect(await page.evaluate(() => document.body.classList.contains('retail-label-printing'))).toBe(false);

  // What the printer gets: print media with the print-only class, as while the dialog is open.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.body.classList.add('retail-label-printing'));
  await expect(page.getByLabel('Product name or code')).toBeHidden();
  await expect(page.getByRole('row').filter({ hasText: 'Salt 1 kg' })).toBeHidden();
  await expect(printButton(page)).toBeHidden();
  await expect(labels(page)).toHaveCount(3);
  for (const label of await labels(page).all()) {
    await expect(label).toBeVisible();
    await expect(label).toHaveCSS('break-inside', 'avoid');
    await expect(label).toHaveCSS('border-top-color', 'rgb(187, 187, 187)');
  }
  const sheet = (await page.getByLabel('Label preview').boundingBox())!;
  expect(sheet.x).toBeLessThanOrEqual(2);
  expect(sheet.y).toBeLessThanOrEqual(2);

  // After the dialog closes the screen is as before.
  await page.evaluate(() => document.body.classList.remove('retail-label-printing'));
  await page.emulateMedia({ media: 'screen' });
  await expect(page.getByLabel('Product name or code')).toBeVisible();
  await expect(printButton(page)).toBeEnabled();
  await expect(labels(page)).toHaveCount(3);
});

test('GLBL-09 the barcode drawn on the Salt label scans Salt at the counter', { tag: '@grocery-smoke' }, async ({ page, browser }) => {
  await openLabels(page);
  await findAndAdd(page, 'Salt', 'Salt 1 kg');
  // A real scanner reading printed paper can't run in CI: the bars are read back from the label instead.
  const code = await readBars(labels(page).first().getByRole('img', { name: 'Barcode 8901000000019' }));
  expect(code).toBe('8901000000019');

  const cashier = await staffOf(shop, 'cashier');
  const counter = await (await browser.newContext()).newPage();
  await openCounter(counter, cashier.email, cashier.password);
  await scan(counter, code);
  const line = counter.getByTestId(`retail-line-${shop.p.salt.id}`);
  await expect(line).toContainText('Salt 1 kg');
  await expect(line.getByRole('cell').nth(4)).toHaveText(rs(25));
  await expect(total(counter)).toHaveText(rs(25));
});

test('GLBL-10 label counts other than 1 to 50 are refused (neg)', async ({ page }) => {
  await openLabels(page);
  await findAndAdd(page, 'Salt', 'Salt 1 kg');
  for (const bad of ['0', '51', '2.5', 'abc', '']) {
    await copiesOf(page, 'Salt 1 kg').fill(bad);
    await expect(page.getByRole('alert')).toHaveText('Type how many labels Salt 1 kg needs, from 1 to 50.');
    await expect(labels(page)).toHaveCount(0);
    await expect(printButton(page)).toBeDisabled();
  }
  await copiesOf(page, 'Salt 1 kg').fill('50');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(labels(page)).toHaveCount(50);
  await expect(printButton(page)).toBeEnabled();
});

test('GLBL-11 at most 200 labels at a time (neg)', async ({ page }) => {
  test.setTimeout(90_000);
  await openLabels(page);
  for (const f of FIGURES.slice(0, 4)) {
    await findAndAdd(page, f.find, f.name);
    await copiesOf(page, f.name).fill('50');
  }
  await expect(labels(page)).toHaveCount(200);
  await expect(printButton(page)).toBeEnabled();

  await findAndAdd(page, 'Rice', 'Rice 5 kg');
  await expect(page.getByRole('alert')).toHaveText('At most 200 labels at a time. Print some, then the rest.');
  await expect(labels(page)).toHaveCount(0);
  await expect(printButton(page)).toBeDisabled();

  await page.getByRole('button', { name: 'Remove Rice 5 kg' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(labels(page)).toHaveCount(200);
  await expect(printButton(page)).toBeEnabled();
});

test('GLBL-12 Remove takes a product off the sheet', async ({ page }) => {
  await openLabels(page);
  await findAndAdd(page, 'Salt', 'Salt 1 kg');
  await findAndAdd(page, 'Sugar', 'Sugar loose');
  await expect(labels(page)).toHaveCount(2);

  await page.getByRole('button', { name: 'Remove Sugar loose' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Sugar loose' })).toHaveCount(0);
  await expect(labels(page)).toHaveCount(1);
  await expect(labels(page).first()).toContainText('Salt 1 kg');

  await page.getByRole('button', { name: 'Remove Salt 1 kg' }).click();
  await expect(page.getByText('Add products to print their labels.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(printButton(page)).toBeDisabled();
});

test('GLBL-13 a search that finds nothing, and an empty search does nothing', async ({ page }) => {
  await openLabels(page);
  await find(page, 'Ghee');
  await expect(page.getByText('No product found.')).toBeVisible();

  const searches: string[] = [];
  page.on('request', (req) => { if (req.url().includes('/api/retail/products')) searches.push(req.url()); });
  await find(page, '');
  await page.waitForTimeout(500);
  expect(searches).toEqual([]);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('GLBL-14 relabel after a price change', async ({ page }) => {
  const own = await groceryShop('GE2E Lbl', { products: ['detergent'] });
  await openLabels(page, own.email);
  await findAndAdd(page, 'Detergent', 'Detergent 1 kg');
  await expect(labels(page).first().locator('.retail-label-price')).toHaveText('₹130.00');
  await expect(labels(page).first().locator('.retail-label-save')).toHaveText('Save ₹10.00');

  await ok(await changeProduct(own.api, own.p.detergent, { sellingPrice: 125 }));
  // A row added before the change keeps the old price until it is removed and added again.
  await expect(labels(page).first().locator('.retail-label-price')).toHaveText('₹130.00');

  await page.getByRole('button', { name: 'Remove Detergent 1 kg' }).click();
  await findAndAdd(page, 'Detergent', 'Detergent 1 kg');
  const label = labels(page).first();
  await expect(label.locator('.retail-label-price')).toHaveText('₹125.00');
  await expect(label.locator('s')).toHaveText('MRP ₹140.00');
  await expect(label.locator('.retail-label-save')).toHaveText('Save ₹15.00');
});

test('GLBL-15 manager prints labels; a cashier has no Shelf labels (neg)', async ({ page, browser }) => {
  await page.addInitScript(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => { (window as unknown as { printed: number }).printed += 1; };
  });
  const manager = await staffOf(shop, 'manager');
  await signIn(page, manager.email, manager.password);
  await openFromMenu(page);
  await findAndAdd(page, 'Salt', 'Salt 1 kg');
  await expect(labels(page)).toHaveCount(1);
  await printButton(page).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

  // Cashier: no menu item, and the page does not open on a direct link.
  const cashier = await staffOf(shop, 'cashier');
  const till = await (await browser.newContext()).newPage();
  await openCounter(till, cashier.email, cashier.password);
  const group = till.getByRole('button', { name: 'Products & stock' });
  if (await group.count()) await group.click();
  await expect(till.getByRole('link', { name: 'Shelf labels' })).toHaveCount(0);
  await till.goto('/retail/labels');
  await till.waitForLoadState('networkidle');
  await expect(till.getByRole('heading', { name: 'Shelf price labels' })).toHaveCount(0);
  await expect(till.getByRole('button', { name: 'Print labels' })).toHaveCount(0);
});

test('GLBL-16 another business never finds this shop\'s products (neg)', async ({ page }) => {
  const other = await groceryShop('GE2E Lbl Other', { products: [] });
  await addProduct(other.api, { name: 'Toor dal 1 kg', barcodes: ['8901000000071'], mrp: 160, sellingPrice: 150, gstRate: 5, hsn: '0713', unit: 'pack' });
  await openLabels(page, other.email);
  for (const text of ['Salt 1 kg', '8901000000019']) {
    await find(page, text);
    await expect(page.getByText('No product found.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Salt 1 kg to the labels' })).toHaveCount(0);
    await expect(page.getByText('₹25.00')).toHaveCount(0);
  }
  // Its own products are found.
  await find(page, 'Toor');
  await expect(page.getByRole('button', { name: 'Add Toor dal 1 kg to the labels' })).toBeVisible();
});
