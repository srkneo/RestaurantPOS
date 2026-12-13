import { test, expect, type Page } from '@playwright/test';
import { addCategory, addItem, addOnPos, ownerApi, pageAs, uid } from './support/pos';

// BUGFIX5: KOT and bill in the print window prints the KOT first, then the bill, in one print; 58 mm bill columns keep a gap.

async function kotAndBill(page: Page, id: string) {
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return null;
    }) as typeof window.open;
    window.print = () => {
      (window as unknown as { __printed: number }).__printed = ((window as unknown as { __printed?: number }).__printed ?? 0) + 1;
    };
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'browser', widthMm: 58 }));
  });
  await page.goto('/pos');
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByLabel('Customer name').fill(`Bf5 Ravi ${id}`);
  await addOnPos(page, `Bf5 Paneer Butter Masala ${id}`);
  const [billRes] = await Promise.all([
    page.waitForResponse((r) => /\/api\/orders\/\d+\/bill$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'KOT & bill', exact: true }).click(),
  ]);
  expect(billRes.ok(), await billRes.text()).toBe(true);
  const bill = await billRes.json();
  const orderId = /\/api\/orders\/(\d+)\/bill/.exec(new URL(billRes.url()).pathname)?.[1];
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.filter((u) => u.startsWith('/print/')).length))
    .toBe(1);
  const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.find((u) => u.startsWith('/print/')) ?? '');
  return { bill, orderId, opened };
}

test('BUGFIX5 KOT and bill in the print window prints the KOT and then the bill once', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `Bf5 Cat ${id}`);
  await addItem(api, { name: `Bf5 Paneer Butter Masala ${id}`, price: 190, categoryId: category.id });
  const page = await pageAs(browser);

  const { bill, orderId, opened } = await kotAndBill(page, id);
  expect(opened).toBe(`/print/bill/${bill.id}?auto=1&kot=${orderId}`);

  await page.goto(opened);
  const kot = page.getByTestId('kot-ticket');
  const receipt = page.getByTestId('bill-receipt');
  await expect(kot).toBeVisible();
  await expect(receipt).toBeVisible();
  await expect(kot).toContainText(`Bf5 Paneer Butter Masala ${id}`);
  const kotBox = await kot.boundingBox();
  const billBox = await receipt.boundingBox();
  expect(kotBox!.y + kotBox!.height).toBeLessThanOrEqual(billBox!.y);
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __printed?: number }).__printed ?? 0)).toBe(1);
});

test('BUGFIX5 58 mm bill keeps qty, rate and amount apart and inside the paper', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `Bf5 Cat ${id}`);
  await addItem(api, { name: `Bf5 Paneer Butter Masala ${id}`, price: 190, categoryId: category.id });
  const page = await pageAs(browser);

  const { bill } = await kotAndBill(page, id);
  await page.goto(`/print/bill/${bill.id}`);
  const receipt = page.getByTestId('bill-receipt');
  await expect(receipt).toBeVisible();
  const layout = await receipt.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const padRight = parseFloat(getComputedStyle(el).paddingRight);
    const row = el.querySelector('tbody tr')!;
    const cells = Array.from(row.querySelectorAll('td.num'));
    const text = (cell: Element) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return range.getBoundingClientRect();
    };
    const [qty, rate, amount] = cells.map(text);
    // Every value on the bill (bill no, date, amounts, taxes, total) and every label, measured by its text.
    const padLeft = parseFloat(getComputedStyle(el).paddingLeft);
    const parts = Array.from(el.querySelectorAll('.receipt-row > span, td, th')).map(text).filter((r) => r.width > 0);
    return {
      width: box.width, right: box.right, padRight, overflow: el.scrollWidth - el.clientWidth,
      qtyRight: qty.right, rateLeft: rate.left, rateRight: rate.right, amountLeft: amount.left, amountRight: amount.right,
      padLeft, outsideRight: parts.filter((r) => r.right > box.right - padRight + 0.5).length,
      outsideLeft: parts.filter((r) => r.left < box.left + padLeft - 0.5).length, parts: parts.length,
    };
  });
  // 48 mm is about 181 CSS pixels; the side room keeps the last digit off the edge.
  expect(layout.width).toBeLessThanOrEqual(182);
  expect(layout.overflow).toBeLessThanOrEqual(0);
  expect(layout.rateLeft - layout.qtyRight).toBeGreaterThanOrEqual(3);
  expect(layout.amountLeft - layout.rateRight).toBeGreaterThanOrEqual(3);
  expect(layout.amountRight).toBeLessThanOrEqual(layout.right - layout.padRight + 0.5);
  // Nothing touches the paper edges: bill no, date, amounts, CGST/SGST and the total all stay inside the side room.
  expect(layout.padLeft).toBeGreaterThanOrEqual(7);
  expect(layout.padRight).toBeGreaterThanOrEqual(7);
  expect(layout.parts).toBeGreaterThan(8);
  expect(layout.outsideRight).toBe(0);
  expect(layout.outsideLeft).toBe(0);
});

test('BUGFIX5 a bill opened without a KOT shows no KOT (negative)', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `Bf5 Cat ${id}`);
  await addItem(api, { name: `Bf5 Paneer Butter Masala ${id}`, price: 190, categoryId: category.id });
  const page = await pageAs(browser);

  const { bill } = await kotAndBill(page, id);
  await page.goto(`/print/bill/${bill.id}?kot=abc`);
  await expect(page.getByTestId('bill-receipt')).toBeVisible();
  await expect(page.getByTestId('kot-ticket')).toHaveCount(0);
});
