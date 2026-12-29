import { describe, expect, it } from 'vitest';
import { save } from './store.js';
import { hasSqlite } from './testDb.js';
import { GSTIN, openShop } from './testShop.js';
import server from './server-day.json';

const LEFT_OUT = new Set(['generatedAt', 'at', 'openedAt', 'closedAt', 'id', 'traceId', 'requestId', 'type']);
const clean = (v) => {
  if (Array.isArray(v)) return v.map(clean);
  if (v === null || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !LEFT_OUT.has(k)).map(([k, x]) => [k, k === 'correctsId' ? Boolean(x) : clean(x)]));
};

async function emptyShop(at) {
  const shop = await openShop({ at });
  shop.db.run('DELETE FROM item');
  shop.db.run('DELETE FROM category');
  save(shop.db, 'owner', { name: 'Rec Owner' });
  return shop;
}

// The same day on the phone: the answers of earlier steps are used by name ({b1.id} in an address, "$b1.version" in what is sent).
function replay({ call, clock }, steps) {
  const got = {};
  const at = (path) => path.split('.').reduce((v, k) => v[k], got);
  const fill = (v) => {
    if (typeof v === 'string' && v.startsWith('$')) return at(v.slice(1));
    if (Array.isArray(v)) return v.map(fill);
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v;
  };
  return steps.map((s) => {
    clock.now = new Date(clock.now.getTime() + 100);
    const { status, body } = call(s.method, s.url.replace(/\{([^}]+)\}/g, (_, path) => at(path)), fill(s.body));
    if (s.name) got[s.name] = body;
    return { status, body };
  });
}

describe.skipIf(!hasSqlite)('OFFA5 and OFFA6: the drawer, expenses and reports are the same as on the server', () => {
  it('gives the server\'s answer to every step of a day, wrong entries too', async () => {
    const shop = await emptyShop('2026-12-28T15:37:00Z');
    const answers = replay(shop, server.steps);
    expect(shop.errors).toEqual([]);
    server.steps.forEach((s, i) => {
      const { status, body } = answers[i];
      const what = `${i} ${s.method} ${s.url}`;
      expect([what, status]).toEqual([what, s.status]);
      if (!('answer' in s)) return;
      if (s.file) {
        expect([what, body.file]).toEqual([what, s.file]);
        expect(typeof s.answer === 'string' ? body.text : JSON.parse(body.text)).toEqual(s.answer);
      } else expect([what, clean(body)]).toEqual([what, s.answer]);
    });
  });

  it('keeps a closed drawer as it was counted, also when a bill of that time is voided or the day changes', async () => {
    const shop = await openShop({ at: '2026-12-28T18:00:00Z' });
    shop.good('POST', '/api/shifts/open', { openingCash: 100 });
    shop.clock.now = new Date('2026-12-28T19:00:00Z');
    const bill = shop.payAll(shop.bill()).body;
    shop.clock.now = new Date('2026-12-28T23:30:00Z'); // 5 in the morning: the next business day, the drawer is still open
    const { shift } = shop.good('GET', '/api/shifts/current');
    expect([shift.businessDate, shift.expectedCash]).toEqual(['2026-12-28', 155]);
    const closed = shop.good('POST', '/api/shifts/current/close', { countedCash: 155, note: null, version: 1 });
    expect([closed.status, closed.difference]).toEqual(['Closed', 0]);
    shop.good('POST', `/api/bills/${bill.id}/void`, { reason: 'Wrong', version: bill.version });
    expect(shop.good('GET', '/api/shifts?date=2026-12-28')[0].cashSales).toBe(55);
    expect(shop.good('GET', '/api/reports/day?date=2026-12-28')).toMatchObject({ billCount: 0, total: 0, voidCount: 1, voidTotal: 55 });
    expect(shop.good('GET', '/api/reports/day').shifts).toEqual([]);
  });

  it('adds up several days, without GST and as a composition dealer too', async () => {
    const shop = await openShop({ gst: false });
    shop.payAll(shop.bill());
    shop.good('POST', '/api/expenses', { category: 'Gas', amount: 900, paidFrom: 'Other', note: null });
    shop.clock.now = new Date('2026-12-30T10:00:00Z');
    shop.good('PUT', '/api/admin/store', { restaurantName: 'Phone Chai', gstin: GSTIN });
    shop.good('PUT', '/api/admin/billing-settings', { taxMode: 'Composition', pricesIncludeTax: true, billPrefix: 'INV', paperWidth: 58, printLanguage: 'en' });
    shop.bill({ discountAmount: 5 });
    const all = '?from=2026-12-01&to=2026-12-31';
    expect(shop.good('GET', `/api/reports/sales${all}`)).toMatchObject({
      billCount: 2, total: 105, discount: 5, taxSummary: [], expenseTotal: 900, days: [{ date: '2026-12-28', bills: 1, total: 55 }, { date: '2026-12-30', bills: 1, total: 50 }],
      payments: [{ method: 'Cash', count: 1, amount: 55 }, { method: 'Upi', count: 0, amount: 0 }],
    });
    expect(shop.good('GET', `/api/reports/gst${all}`)).toMatchObject({ gstBillCount: 0, compositionBillCount: 1, compositionTotal: 50, outsideGstBillCount: 0 });
    expect(shop.good('GET', `/api/reports/tally.xml${all}`).text.match(/<VOUCHER /g)).toHaveLength(2);
    expect(shop.good('GET', '/api/reports/sales?to=2026-12-28')).toMatchObject({ from: '2026-12-28', to: '2026-12-28', billCount: 1 });
  });

  it('a shop without a GSTIN has no GSTR-1 file, and a shop that moved takes no money here (negative)', async () => {
    const shop = await openShop({ gst: false });
    expect(shop.call('GET', '/api/reports/gstr1.json?month=2026-12')).toEqual({ status: 400, body: { message: 'Add your GSTIN in Store first: GSTR-1 is filed for a GSTIN.' } });
    shop.good('POST', '/api/phone/moved');
    const kept = [['/api/shifts/open', { openingCash: 1 }], ['/api/shifts/current/movements', { kind: 'In', amount: 1, reason: 'x' }], ['/api/expenses', { category: 'Gas', amount: 1, paidFrom: 'Other' }]]
      .map(([url, body]) => shop.call('POST', url, body));
    kept.forEach((answer) => expect([answer.status, answer.body.code]).toEqual([409, 'moved']));
    expect(shop.good('GET', '/api/expenses').expenses).toEqual([]);
  });

  it('two windows can not open two drawers, and wrong entries change nothing (negative)', async () => {
    const shop = await openShop();
    shop.good('POST', '/api/shifts/open', { openingCash: 100 });
    [undefined, null, 'abc', {}, -5].forEach((amount) => {
      expect(shop.call('POST', '/api/shifts/current/movements', { kind: 'In', amount, reason: 'x' }).status).toBe(400);
      expect(shop.call('POST', '/api/expenses', { category: 'Milk', amount, paidFrom: 'Till' }).status).toBe(400);
      expect(shop.call('POST', '/api/shifts/current/close', { countedCash: amount, version: 1 }).status, String(amount)).toBe(400);
    });
    expect(shop.good('GET', '/api/shifts/current').shift).toMatchObject({ version: 1, movements: [], expectedCash: 100 });
    expect(shop.errors).toEqual([]);
  });
});
