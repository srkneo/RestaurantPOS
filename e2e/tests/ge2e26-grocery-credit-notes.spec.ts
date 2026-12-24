import { test, expect } from '@playwright/test';
import { ok, signIn, OWNER_PASSWORD } from './support/pos';
import { apiAs, expectRefused } from './support/biz';
import { groceryShop, sell, staffOf } from './support/grocery';

// P7-05b (Mahesh, 15 Dec 2026): grocery credit notes (GCN-01 to GCN-03). Every return is a credit note against its bill,
// numbered CN/26-27/1 per outlet and financial year, with the GST taken back by rate; Returns opens and prints it, and
// the accountant gets a CSV of credit notes by GST rate. Owner and manager only.
const FIRST_NOTE = /^CN\/\d{2}-\d{2}\/1$/;

// Salt 2 x ₹25 (5% GST) and butter 1 x ₹56 (12% GST); then one salt and the butter come back: ₹81.00.
async function billAndReturn(prefix: string) {
  const shop = await groceryShop(prefix, { stock: true });
  const bill = await sell(shop.api, [[shop.p.salt, 2], [shop.p.butter, 1]]);
  const back = await ok(await shop.api.post(`/api/retail/returns/bill/${bill.number}`, { data: {
    lines: [{ position: 1, quantity: 1 }, { position: 2, quantity: 1 }], refund: 'cash', reason: 'Damaged pack',
  } })) as { id: number; amount: number; creditNoteNo: string };
  return { shop, bill, back };
}

test.describe('Grocery credit notes', () => {
  test('GCN-01 a return gets a credit note number, opens with the GST by rate and prints', { tag: '@grocery-smoke' }, async ({ page }) => {
    const { shop, bill, back } = await billAndReturn('Credit Kirana');
    expect(back.amount).toBe(81);
    expect(back.creditNoteNo).toMatch(FIRST_NOTE);

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/returns');
    const row = page.getByTestId(`retail-return-${back.id}`);
    await expect(row).toContainText(back.creditNoteNo, { timeout: 10_000 });
    await page.evaluate(() => {
      const w = window as unknown as { printed: number; print: () => void };
      w.printed = 0;
      w.print = () => { w.printed += 1; };
    });
    await row.getByRole('button', { name: `Open credit note ${back.creditNoteNo}` }).click();
    const note = page.getByTestId('retail-credit-note');
    await expect(page.getByTestId('retail-credit-note-number')).toContainText(`Credit note no. ${back.creditNoteNo}`);
    await expect(note).toContainText(`Against bill ${bill.billNo}`);
    await expect(note).toContainText('GSTIN 24ABCDE1234F1Z5');
    await expect(note).toContainText('Salt 1 kg');
    await expect(note).toContainText('Butter 100 g');
    await expect(page.getByTestId('retail-credit-note-total')).toHaveText('₹81.00');
    const gst = page.getByRole('table', { name: 'GST taken back by rate' });
    await expect(gst.locator('tbody tr')).toHaveCount(2);
    await expect(gst.locator('tbody tr').nth(1)).toHaveText(/12%\s*50\.00\s*3\.00\s*3\.00/);
    await expect(note).toContainText('Reason: Damaged pack');
    await page.getByRole('button', { name: 'Print credit note' }).click();
    expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
    await page.getByRole('button', { name: 'Back to returns' }).click();
    await expect(page.getByTestId(`retail-return-${back.id}`)).toBeVisible();

    // The next return of the year gets the next number.
    const second = await ok(await shop.api.post(`/api/retail/returns/bill/${bill.number}`, { data: {
      lines: [{ position: 1, quantity: 1 }], refund: 'cash', reason: 'Wrong item',
    } })) as { creditNoteNo: string };
    expect(second.creditNoteNo).toBe(back.creditNoteNo.replace(/1$/, '2'));
  });

  test('GCN-02 the credit notes CSV has one row per note and GST rate, with a total', async ({ page }) => {
    const { shop, back } = await billAndReturn('Credit Kirana');
    const res = await shop.api.get('/api/retail/returns/credit-notes/csv');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    const rows = (await res.text()).split('\n').filter((line) => line.length > 0);
    expect(rows[0]).toBe('Credit note,Date,Bill,Bill date,Customer,Refund,GST rate,Taxable,CGST,SGST,Total,Reason');
    expect(rows).toHaveLength(4);
    expect(rows[1].startsWith(`${back.creditNoteNo},`)).toBe(true);
    expect(rows[1]).toContain(',Cash,5,');
    expect(rows[2]).toContain(',Cash,12,50.00,3.00,3.00,56.00,Damaged pack');
    expect(rows[3].startsWith('Total,')).toBe(true);
    expect(rows[3]).toContain(',81.00,');

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/returns');
    const today = new Date().toISOString().slice(0, 10);
    await page.getByLabel('Credit notes from').fill(today);
    await page.getByLabel('Up to').fill(today);
    await expect(page.getByRole('link', { name: 'Download credit notes (CSV)' }))
      .toHaveAttribute('href', `/api/retail/returns/credit-notes/csv?from=${today}&to=${today}`);
  });

  test('GCN-03 cashiers, other returns and long ranges are refused (neg)', async ({ page }) => {
    const { shop, back } = await billAndReturn('Credit Kirana');
    const cashier = await staffOf(shop, 'cashier');
    const till = await apiAs(cashier.email, cashier.password);
    await expectRefused(await till.get(`/api/retail/returns/${back.id}/credit-note`), 403, 'Only the owner or manager can take returns.');
    await expectRefused(await till.get('/api/retail/returns/credit-notes/csv'), 403, 'Only the owner or manager can take returns.');
    await expectRefused(await shop.api.get('/api/retail/returns/999999/credit-note'), 404, 'No return has this number at this shop.');
    await expectRefused(await shop.api.get('/api/retail/returns/credit-notes/csv?from=2026-01-01&to=2026-12-01'), 400, 'Pick at most 92 days.');

    await signIn(page, shop.email, OWNER_PASSWORD);
    await page.goto('/retail/returns');
    await page.getByLabel('Credit notes from').fill('2026-12-20');
    await page.getByLabel('Up to').fill('2026-12-10');
    await expect(page.getByText('The end date is before the start date.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download credit notes (CSV)' })).toBeDisabled();
  });
});
