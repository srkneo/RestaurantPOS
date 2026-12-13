import { test, expect } from '@playwright/test';
import { addCategory, addItem, addOnPos, addStaff, ok, ownerApi, pageAs, uid } from './support/pos';

// KOTP1: one tap places the order and makes + prints the bill (it stays unpaid); a waiter does not get the button.

test('KOTP1 KOT & bill places the order, makes the unpaid bill and opens its print', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const category = await addCategory(api, `Kotp Cat ${id}`);
  await addItem(api, { name: `Kotp Idli ${id}`, price: 60, categoryId: category.id });

  const page = await pageAs(browser);
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  await page.goto('/pos');
  await page.getByRole('button', { name: 'Takeaway', exact: true }).click();
  await page.getByLabel('Customer name').fill(`Kotp Ravi ${id}`);
  await addOnPos(page, `Kotp Idli ${id}`);

  const [billRes] = await Promise.all([
    page.waitForResponse((r) => /\/api\/orders\/\d+\/bill$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'KOT & bill', exact: true }).click(),
  ]);
  expect(billRes.ok(), await billRes.text()).toBe(true);
  const bill = await billRes.json();
  const orderId = /\/api\/orders\/(\d+)\/bill/.exec(new URL(billRes.url()).pathname)?.[1];

  // BUGFIX5: the print window shows the KOT first, then the bill.
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.find((u) => u.startsWith('/print/bill/')) ?? ''))
    .toBe(`/print/bill/${bill.id}?auto=1&kot=${orderId}`);
  await expect(page.getByText('Bill made and sent to print.')).toBeVisible();

  // The bill is made for that order and stays unpaid.
  const again = await ok(await api.get(`/api/orders/${orderId}/bill`));
  expect(again.id).toBe(bill.id);
  expect(Number(again.amountDue)).toBeGreaterThan(0);
});

test('KOTP1 a waiter sees only Place order (negative)', async ({ browser }) => {
  const api = await ownerApi();
  const id = uid();
  const waiter = await addStaff(api, 'waiter', `Kotp Kiran ${id}`);
  const page = await pageAs(browser, waiter.email, waiter.password);
  await page.goto('/pos');
  await expect(page.getByRole('button', { name: 'Place order', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'KOT & bill', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'KOT & print bill', exact: true })).toHaveCount(0);
});
