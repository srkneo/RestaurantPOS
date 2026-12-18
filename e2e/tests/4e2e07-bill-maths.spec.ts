import { test, expect, type APIRequestContext } from '@playwright/test';
import { ok } from './support/pos';
import {
  GSTIN, category, dish, expectRefused, getBill, makeBill, newBusiness, order, payBill, putBilling, putSettings, putStore,
} from './support/biz';

// 4E2E07: manual test plan section 9, bill maths (BILL-02 A-H, 03, 05, 06, 07, 09, 12, 13, 14, 15, 16, 17, 18, 19).
// Each tax mode gets its own fresh business, so no other test sees the change.

async function taxBusiness(prefix: string, taxMode: 'Regular' | 'Composition' | 'None', pricesIncludeTax = false) {
  const biz = await newBusiness(prefix);
  if (taxMode !== 'None') await ok(await putStore(biz.api, { gstin: GSTIN }));
  await ok(await putBilling(biz.api, { taxMode, pricesIncludeTax }));
  const cat = await category(biz.api, 'Bill maths');
  return { ...biz, cat: cat.id as number };
}

async function billFor(api: APIRequestContext, lines: { menuItemId: number; quantity: number; measure?: number }[],
  billData: Record<string, unknown> = {}, orderExtra: Record<string, unknown> = {}) {
  const o = await order(api, lines, orderExtra);
  return makeBill(api, o.orderId, billData);
}

function sums(bill: any) {
  return { taxable: bill.taxableValue, cgst: bill.cgst, sgst: bill.sgst, roundOff: bill.roundOff, total: bill.total };
}

test.describe('BILL-02 Regular, prices without GST', () => {
  let biz: Awaited<ReturnType<typeof taxBusiness>>;
  let tikka: number, lassi: number, coffee: number;
  test.beforeAll(async () => {
    biz = await taxBusiness('E2E Bill Excl', 'Regular', false);
    tikka = (await dish(biz.api, biz.cat, 'Paneer Tikka', 180, { taxRate: 5 })).id;
    lassi = (await dish(biz.api, biz.cat, 'Sweet Lassi', 60, { taxRate: 5 })).id;
    coffee = (await dish(biz.api, biz.cat, 'Cold Coffee', 99, { taxRate: 18 })).id;
  });

  test('A: 2 tikka and 1 lassi at 5% come to 441', async () => {
    const bill = await billFor(biz.api, [{ menuItemId: tikka, quantity: 2 }, { menuItemId: lassi, quantity: 1 }]);
    expect(sums(bill)).toEqual({ taxable: 420, cgst: 10.5, sgst: 10.5, roundOff: 0, total: 441 });
  });

  test('B: the same with a 50 rupee discount comes to 389 with 0.50 round off', async () => {
    const bill = await billFor(biz.api, [{ menuItemId: tikka, quantity: 2 }, { menuItemId: lassi, quantity: 1 }], { discountAmount: 50 });
    expect(bill.discount).toBe(50);
    expect(sums(bill)).toEqual({ taxable: 370, cgst: 9.25, sgst: 9.25, roundOff: 0.5, total: 389 });
    const split = bill.lines.filter((l: any) => !l.chargeKind).map((l: any) => l.discount).sort((a: number, b: number) => b - a);
    expect(split).toEqual([42.86, 7.14]);
  });

  test('E: cold coffee 99 at 18% comes to 117', async () => {
    const bill = await billFor(biz.api, [{ menuItemId: coffee, quantity: 1 }]);
    expect(sums(bill)).toEqual({ taxable: 99, cgst: 8.91, sgst: 8.91, roundOff: 0.18, total: 117 });
  });

  test('H: tikka, coffee and a 20 rupee packing charge come to 329', async () => {
    await ok(await putSettings(biz.api, { packingCharge: 20 }));
    try {
      const bill = await billFor(biz.api, [{ menuItemId: tikka, quantity: 1 }, { menuItemId: coffee, quantity: 1 }]);
      expect(bill.packingCharge).toBe(20);
      expect(sums(bill)).toEqual({ taxable: 299, cgst: 15.21, sgst: 15.21, roundOff: -0.42, total: 329 });
    } finally {
      await ok(await putSettings(biz.api, { packingCharge: 0 }));
    }
  });

  test('BILL-03 a 10% discount on bill A comes to 397', async () => {
    const bill = await billFor(biz.api, [{ menuItemId: tikka, quantity: 2 }, { menuItemId: lassi, quantity: 1 }], { discountPercent: 10 });
    expect(bill.discount).toBe(42);
    expect(sums(bill)).toEqual({ taxable: 378, cgst: 9.45, sgst: 9.45, roundOff: 0.1, total: 397 });
  });

  test('BILL-19 every bill adds up: items minus discount plus GST plus round off', async () => {
    for (const data of [{}, { discountAmount: 37 }, { discountPercent: 7.5 }]) {
      const bill = await billFor(biz.api, [{ menuItemId: tikka, quantity: 3 }, { menuItemId: coffee, quantity: 2 }], data);
      const sum = bill.itemsTotal - bill.discount + bill.packingCharge + bill.deliveryCharge + bill.cgst + bill.sgst + bill.roundOff;
      expect(Math.round(sum * 100) / 100).toBe(bill.total);
      expect(Number.isInteger(bill.total)).toBe(true);
    }
  });

  test('BILL-05 discount in both ways, above 100%, negative or above the items total is refused', async () => {
    const lines = [{ menuItemId: tikka, quantity: 1 }];
    const tries: [Record<string, unknown>, string][] = [
      [{ discountPercent: 10, discountAmount: 10 }, 'Give a discount in percent or in rupees, not both.'],
      [{ discountPercent: 101 }, 'The discount percent must be between 0 and 100.'],
      [{ discountPercent: -5 }, 'The discount percent must be between 0 and 100.'],
      [{ discountAmount: -10 }, 'The discount must be between 0 and the items total.'],
      [{ discountAmount: 181 }, 'The discount must be between 0 and the items total.'],
    ];
    for (const [data, message] of tries) {
      const o = await order(biz.api, lines);
      await expectRefused(await biz.api.post(`/api/orders/${o.orderId}/bill`, { data }), 400, message);
    }
  });

  test('BILL-12 customer GSTIN rules, the 50,000 rupee rule and no change after payment', async () => {
    const bill = await billFor(biz.api, [{ menuItemId: tikka, quantity: 1 }]);
    const put = (data: Record<string, unknown>) => biz.api.put(`/api/bills/${bill.id}/buyer`, { data: { version: bill.version, ...data } });
    await expectRefused(await put({ gstin: '24AAACC1206D1Z', name: 'Buyer Ltd', address: 'Station Road, Anand' }), 400, 'Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM.');
    await expectRefused(await put({ gstin: '27AAPFU0939F1ZV', name: null, address: null }), 400, "A bill with the customer's GSTIN needs their name and address.");
    await expectRefused(await put({ gstin: GSTIN, name: 'Buyer Ltd', address: 'Station Road, Anand' }), 400, 'This is your own GSTIN. Enter the customer');
    const withBuyer = await ok(await put({ gstin: '27AAPFU0939F1ZV', name: 'Buyer Ltd', address: 'Station Road, Anand' }));
    expect(withBuyer.buyerGstin).toBe('27AAPFU0939F1ZV');
    const paid = await payBill(biz.api, withBuyer);
    await expectRefused(await biz.api.put(`/api/bills/${bill.id}/buyer`, {
      data: { version: paid.version, gstin: null, name: null, address: null },
    }), 400, 'A paid bill cannot be changed. Make a credit note instead.');

    const big = await dish(biz.api, biz.cat, 'Party Platter', 25000, { taxRate: 5 });
    const large = await billFor(biz.api, [{ menuItemId: big.id, quantity: 2 }]);
    expect(large.needsBuyerDetails).toBe(true);
    await expectRefused(await biz.api.post(`/api/bills/${large.id}/payments`, {
      data: { method: 'Cash', amount: large.amountDue, tendered: large.amountDue, reference: null, version: large.version },
    }), 400, "Bills of Rs 50,000 or more need the customer's name and address");
  });

  test('BILL-13 a dish outside GST bills alone with a note, mixed with a GST dish is refused', async () => {
    const beer = await dish(biz.api, biz.cat, 'Beer Pint', 250, { taxRate: 0, outsideGst: true });
    const alone = await billFor(biz.api, [{ menuItemId: beer.id, quantity: 1 }]);
    expect([alone.cgst, alone.sgst, alone.total]).toEqual([0, 0, 250]);
    expect(alone.taxNote ?? '').toContain('Items outside GST (alcohol)');
    const mixed = await order(biz.api, [{ menuItemId: beer.id, quantity: 1 }, { menuItemId: tikka, quantity: 1 }]);
    await expectRefused(await biz.api.post(`/api/orders/${mixed.orderId}/bill`, { data: {} }), 400,
      'Dishes outside GST (such as alcohol) cannot be on a GST bill with other dishes.');
  });

  test('BILL-14 and 15 buy one get one: 1 gets nothing free, 4 get 2 free, only when asked', async () => {
    const pizza = await dish(biz.api, biz.cat, 'Farmhouse Pizza', 200, { taxRate: 5, buyOneGetOne: true });
    const one = await billFor(biz.api, [{ menuItemId: pizza.id, quantity: 1 }], { applyBuyOneGetOne: true });
    expect(one.buyOneGetOneValue).toBe(0);
    const four = await billFor(biz.api, [{ menuItemId: pizza.id, quantity: 4 }], { applyBuyOneGetOne: true });
    expect(four.buyOneGetOneValue).toBe(400);
    expect(four.taxableValue).toBe(400);
    const notAsked = await billFor(biz.api, [{ menuItemId: pizza.id, quantity: 4 }], { applyBuyOneGetOne: false });
    expect(notAsked.buyOneGetOneValue).toBe(0);
    expect(notAsked.taxableValue).toBe(800);
  });

  test('BILL-16 and 17 complimentary: the whole order makes a paid bill of 0, bad requests are refused', async () => {
    const o = await order(biz.api, [{ menuItemId: tikka, quantity: 1 }, { menuItemId: lassi, quantity: 1 }]);
    const comp = (data: Record<string, unknown>) => biz.api.post(`/api/orders/${o.orderId}/complimentary`, { data: { itemIds: [], wholeOrder: false, reason: 'Owner guest', approverPin: null, free: true, ...data } });
    await expectRefused(await comp({ wholeOrder: true, reason: 'ok' }), 400, 'Give a reason of 3 to 100 characters.');
    await expectRefused(await comp({ wholeOrder: true, reason: 'x'.repeat(101) }), 400, 'Give a reason of 3 to 100 characters.');
    await expectRefused(await comp({ itemIds: [] }), 400, 'Choose the items of this order to make complimentary.');
    const made = await makeBill(biz.api, o.orderId);
    const done = await ok(await comp({ wholeOrder: true }));
    expect(done.billId).toBe(made.id);
    expect(done.complimentaryValue).toBe(240);
    const bill = await getBill(biz.api, done.billId);
    expect([bill.total, bill.status]).toEqual([0, 'Paid']);
    expect(bill.complimentaryReason).toBe('Owner guest');

    const paidOrder = await order(biz.api, [{ menuItemId: tikka, quantity: 1 }]);
    const paidBill = await makeBill(biz.api, paidOrder.orderId);
    await payBill(biz.api, paidBill);
    await expectRefused(await biz.api.post(`/api/orders/${paidOrder.orderId}/complimentary`, {
      data: { itemIds: [], wholeOrder: true, reason: 'Late food', approverPin: null, free: true },
    }), 409, 'This bill is already paid. Void it first if it must change.');
  });

  test('BILL-18 charges: 0 removes packing, dine-in takes none, a discount does not cut the charge', async () => {
    await ok(await putSettings(biz.api, { packingCharge: 20 }));
    try {
      const removed = await billFor(biz.api, [{ menuItemId: tikka, quantity: 1 }], { packingCharge: 0 });
      expect(removed.packingCharge).toBe(0);
      const discounted = await billFor(biz.api, [{ menuItemId: tikka, quantity: 1 }], { discountAmount: 30 });
      expect(discounted.packingCharge).toBe(20);
      expect(discounted.discount).toBe(30);
      const tables = await ok(await biz.api.get('/api/tables'));
      const dine = await order(biz.api, [{ menuItemId: tikka, quantity: 1 }], { orderType: 'DineIn', table: tables[0].id, customerName: null });
      await expectRefused(await biz.api.post(`/api/orders/${dine.orderId}/bill`, { data: { packingCharge: 10 } }), 400,
        'Packing and delivery charges are only for takeaway and delivery orders.');
      const dineBill = await makeBill(biz.api, dine.orderId);
      expect([dineBill.packingCharge, dineBill.deliveryCharge]).toEqual([0, 0]);
      const take = await order(biz.api, [{ menuItemId: tikka, quantity: 1 }]);
      await expectRefused(await biz.api.post(`/api/orders/${take.orderId}/bill`, { data: { deliveryCharge: 30 } }), 400,
        'A delivery charge is only for delivery orders.');
      await expectRefused(await biz.api.post(`/api/orders/${take.orderId}/bill`, { data: { packingCharge: 501 } }), 400,
        'The packing charge must be from 0 to 500.');
    } finally {
      await ok(await putSettings(biz.api, { packingCharge: 0 }));
    }
  });
});

test('BILL-02 C and D: prices with GST inside', async () => {
  const biz = await taxBusiness('E2E Bill Incl', 'Regular', true);
  const dosa = await dish(biz.api, biz.cat, 'Masala Dosa', 105, { taxRate: 5 });
  const coffee = await dish(biz.api, biz.cat, 'Cold Coffee', 99, { taxRate: 18 });
  const c = await billFor(biz.api, [{ menuItemId: dosa.id, quantity: 1 }]);
  expect(sums(c)).toEqual({ taxable: 100, cgst: 2.5, sgst: 2.5, roundOff: 0, total: 105 });
  const d = await billFor(biz.api, [{ menuItemId: coffee.id, quantity: 1 }]);
  expect(sums(d)).toEqual({ taxable: 83.9, cgst: 7.55, sgst: 7.55, roundOff: 0, total: 99 });
});

test('BILL-02 F: composition charges no GST and rounds 100.50 to 101', async () => {
  const biz = await taxBusiness('E2E Bill Comp', 'Composition');
  const chai = await dish(biz.api, biz.cat, 'Masala Chai', 33.5, { taxRate: 5 });
  const bill = await billFor(biz.api, [{ menuItemId: chai.id, quantity: 3 }]);
  expect([bill.itemsTotal, bill.cgst, bill.sgst, bill.roundOff, bill.total]).toEqual([100.5, 0, 0, 0.5, 101]);
  expect(bill.taxMode).toBe('Composition');
});

test('BILL-02 G and BILL-13: no GST outlet bills 375 g at 400/kg as 150, and beer with food together', async () => {
  const biz = await taxBusiness('E2E Bill NoGst', 'None');
  const paneer = await dish(biz.api, biz.cat, 'Loose Paneer', 400, { taxRate: 0, sellUnit: 'kg' });
  const bill = await billFor(biz.api, [{ menuItemId: paneer.id, quantity: 1, measure: 0.375 }]);
  expect([bill.itemsTotal, bill.cgst, bill.sgst, bill.total]).toEqual([150, 0, 0, 150]);
  const beer = await dish(biz.api, biz.cat, 'Beer Pint', 250, { taxRate: 0, outsideGst: true });
  const mixed = await billFor(biz.api, [{ menuItemId: beer.id, quantity: 1 }, { menuItemId: paneer.id, quantity: 1, measure: 0.5 }]);
  expect(mixed.total).toBe(450);
  await expectRefused(await biz.api.put(`/api/bills/${mixed.id}/buyer`, {
    data: { version: mixed.version, gstin: '27AAPFU0939F1ZV', name: 'Buyer Ltd', address: 'Station Road, Anand' },
  }), 400, 'This bill has no GST, so a customer GSTIN cannot be added.');
});

test('BILL-06, 07 and 09: numbers start at 000001, a void keeps its number, two bills at once get two numbers', async () => {
  const biz = await taxBusiness('E2E Bill Numbers', 'None');
  const tea = await dish(biz.api, biz.cat, 'Cutting Tea', 15, { taxRate: 0 });
  const seq = (bill: any) => Number(/(\d{6})$/.exec(bill.invoiceNumber)![1]);
  const first = await billFor(biz.api, [{ menuItemId: tea.id, quantity: 1 }]);
  expect(seq(first)).toBe(1);
  const voided = await ok(await biz.api.post(`/api/bills/${first.id}/void`, { data: { reason: 'Wrong table', version: first.version } }));
  expect(voided.status).toBe('Void');
  expect(voided.invoiceNumber).toBe(first.invoiceNumber);
  await expectRefused(await biz.api.post(`/api/bills/${first.id}/void`, { data: { reason: 'Again', version: voided.version } }), 400, 'This bill is already void.');
  const second = await billFor(biz.api, [{ menuItemId: tea.id, quantity: 1 }]);
  expect(seq(second)).toBe(2);
  const [a, b] = await Promise.all([1, 2].map(() => billFor(biz.api, [{ menuItemId: tea.id, quantity: 1 }])));
  expect([seq(a), seq(b)].sort()).toEqual([3, 4]);
});
