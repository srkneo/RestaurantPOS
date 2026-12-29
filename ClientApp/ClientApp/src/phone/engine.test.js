import { beforeEach, describe as group, expect, it } from 'vitest';
import server from './server-answers.json';
import { billNumber, yearOf } from './bills.js';
import { hasSqlite } from './testDb.js';
import { GSTIN, openShop } from './testShop.js';

const describe = group.skipIf(!hasSqlite);

let shop;
beforeEach(async () => { shop = await openShop(); });
const message = (answer) => [answer.status, answer.body?.message];
const fields = (o) => Object.keys(o).sort();

describe('the phone answers like the server', () => {
  it('makes the same paid bill as the server made for the same order', () => {
    const { bill, good, order, payAll } = shop;
    const paid = payAll(bill()).body;
    expect(fields(paid)).toEqual(fields(server.bill));
    const same = ({ id, orderId, issuedAt, paidAt, payments, ...rest }) => ({ ...rest, ids: [id, orderId].map(Boolean), times: [issuedAt, paidAt].map(Boolean), payments: payments.map((p) => ({ ...p, id: 0, receivedAt: '' })) });
    expect(same(paid)).toEqual(same(server.bill));
    const list = good('GET', '/api/orders');
    expect(list).toHaveLength(1);
    expect(fields(list[0])).toEqual(fields(server.order));
    expect(fields(list[0].items[0])).toEqual(fields(server.order.items[0]));
    expect(list[0].status).toBe('Completed');
    expect(order().tokenNumber).toBe(2);
  });

  it.each([['menuItem', '/api/menuitems', true], ['menuAdminItem', '/api/admin/menu/items', true], ['category', '/api/admin/menu/categories', true], ['settings', '/api/store/settings'],
    ['printSettings', '/api/print-settings'], ['billing', '/api/admin/billing-settings'], ['store', '/api/admin/store'], ['me', '/api/auth/me']])('%s has the fields the screens read', (name, url, list) => {
    const body = shop.good('GET', url);
    expect(fields(list ? body[0] : body)).toEqual(expect.arrayContaining(fields(server[name])));
  });

  it('answers everything the order, menu and settings pages ask for when they open', () => {
    ['/api/about', '/api/me/capabilities', '/api/licence/status', '/api/licence/backups', '/api/store', '/api/print/shop-printer', '/api/menus', '/api/admin/menus', '/api/admin/menu/sync',
      '/api/admin/menu/stations', '/api/admin/review-link', '/api/admin/discount-limit', '/api/admin/approval-rules'].forEach((url) => expect(shop.call('GET', url).status, url).toBe(200));
    expect(shop.good('GET', '/api/about')).toMatchObject({ phoneAlone: true, shopPc: false });
  });

  it('answers 404 for an address it does not know and 403 for tables', () => {
    expect(shop.call('GET', '/api/nothing').status).toBe(404);
    expect(shop.call('DELETE', '/api/orders').status).toBe(404);
    expect(shop.call('GET', '/api/orders/99').status).toBe(404);
    expect(shop.call('GET', '/api/orders/1/bill').status).toBe(404);
    expect(shop.call('GET', '/api/tables')).toMatchObject({ status: 403, body: { capability: 'tables' } });
  });
});

describe('orders', () => {
  it('takes the same order only once, also when the button is pressed twice', () => {
    const again = { clientOrderId: '67e96dc5-0158-4043-9d33-7d42adcbdf5e' };
    expect(shop.order(undefined, again)).toEqual(shop.order(undefined, again));
    expect(shop.good('GET', '/api/orders')).toHaveLength(1);
  });

  it('keeps name and price of the order when the menu changes later', () => {
    const { chai, good, order, tea } = shop;
    const { orderId } = order();
    good('PUT', `/api/admin/menu/items/${chai.id}`, { name: 'Ginger Chai', price: 99, categoryId: tea.id, isVeg: true, isAvailable: true, taxRate: 18, sortOrder: 0 });
    expect(good('GET', `/api/orders/${orderId}`).items[0]).toMatchObject({ itemName: 'Masala Chai', unitPrice: 20 });
    expect(good('POST', `/api/orders/${orderId}/bill`, {})).toMatchObject({ total: 55, cgst: 1.31 });
  });

  it('starts the tokens again at 1 on a new business day, which begins at 4 in the morning', () => {
    const { clock, good, order } = shop;
    expect(order().tokenNumber).toBe(1);
    clock.now = new Date('2026-12-28T22:29:00Z'); // 3:59 at night in India
    expect(order().tokenNumber).toBe(2);
    clock.now = new Date('2026-12-28T22:30:00Z');
    expect(order().tokenNumber).toBe(1);
    expect(good('GET', '/api/orders')).toHaveLength(1);
    expect(good('GET', '/api/orders?date=2026-12-28')).toHaveLength(2);
  });

  it('changes and cancels an order until it has a bill', () => {
    const { call, chai, good, order } = shop;
    const { orderId, version } = order();
    const changed = good('POST', `/api/orders/${orderId}/items`, { version, items: [{ menuItemId: chai.id, quantity: 3 }] });
    expect(changed).toMatchObject({ version: 2, items: [{ quantity: 3 }] });
    expect(message(call('POST', `/api/orders/${orderId}/items`, { version, items: [] }))).toEqual([409, 'This order was changed on another screen.']);
    expect(message(call('POST', `/api/orders/${orderId}/cancel`, { version: 2, reason: ' ' }))).toEqual([400, 'Give a reason for cancelling.']);
    good('POST', `/api/orders/${orderId}/bill`, {});
    expect(call('POST', `/api/orders/${orderId}/cancel`, { version: 2, reason: 'x' })).toMatchObject({ status: 409, body: { code: 'billed' } });
    const second = order();
    expect(good('POST', `/api/orders/${second.orderId}/cancel`, { version: 1, reason: 'Guest left' })).toMatchObject({ status: 'Cancelled', cancelReason: 'Guest left' });
    expect(message(call('POST', `/api/orders/${second.orderId}/bill`, {}))).toEqual([400, 'A cancelled order cannot be billed.']);
    expect(message(call('PUT', `/api/orders/${second.orderId}/status`, { status: 'Completed' }))).toEqual([400, 'Cannot change status from Cancelled to Completed']);
  });

  it('sells an open item with a typed name and price', () => {
    expect(shop.bill({}, [{ openName: ' Special lunch ', openPrice: 120.5, quantity: 2 }])).toMatchObject({ itemsTotal: 241, lines: [{ itemName: 'Special lunch', taxRate: 5 }] });
  });

  it.each([
    [{ items: [] }, 'Order must contain at least one item.'], [{ items: null }, 'Order must contain at least one item.'],
    [{ items: [{ menuItemId: 999, quantity: 1 }] }, 'An item in the order is not on the menu.'], [{ items: [{ menuItemId: 1, quantity: 0 }] }, 'Quantity must be between 1 and 99.'],
    [{ items: [{ menuItemId: 1, quantity: 100 }] }, 'Quantity must be between 1 and 99.'], [{ items: [{ menuItemId: 1, quantity: 1.5 }] }, 'Quantity must be between 1 and 99.'],
    [{ items: [{ menuItemId: 1, quantity: 1, note: 'x'.repeat(201) }] }, 'A note can be at most 200 characters.'],
    [{ items: [{ openName: '', openPrice: 5 }] }, 'Give the open item a name (1 to 60 characters).'], [{ items: [{ openName: 'A', openPrice: 0 }] }, 'The open item price must be more than 0 and at most 2000.'],
    [{ items: [{ openName: 'A', openPrice: 2000.01 }] }, 'The open item price must be more than 0 and at most 2000.'],
    [{ orderType: 'DineIn' }, 'Dine-in orders are turned off for this outlet.'], [{ orderType: 'Delivery' }, 'Delivery orders are turned off for this outlet.'],
    [{ customerPhone: 'abc' }, 'Enter a valid phone number.'], [{ customerName: 'x'.repeat(101) }, 'Customer name can be at most 100 characters.'],
  ])('refuses %j', (more, want) => {
    expect(message(shop.call('POST', '/api/orders', { orderType: 'Takeaway', items: [{ menuItemId: 1, quantity: 1 }], ...more }))).toEqual([400, want]);
    expect(shop.good('GET', '/api/orders')).toHaveLength(0);
  });

  it('refuses a sold out dish, and a dish outside its serving hours', () => {
    const { call, chai, clock, good, tea } = shop;
    const wanted = { orderType: 'Takeaway', items: [{ menuItemId: chai.id, quantity: 1 }] };
    good('PUT', `/api/admin/menu/items/${chai.id}/availability`, { isAvailable: false });
    expect(message(call('POST', '/api/orders', wanted))).toEqual([400, 'Masala Chai is sold out.']);
    good('PUT', `/api/admin/menu/items/${chai.id}/availability`, { isAvailable: true });
    good('PUT', `/api/admin/menu/categories/${tea.id}`, { name: 'Tea', sortOrder: 1, availableFrom: '07:00', availableTo: '11:00' });
    expect(message(call('POST', '/api/orders', wanted))).toEqual([400, 'Masala Chai is served only 07:00-11:00.']);
    expect(good('GET', '/api/menuitems')).toHaveLength(0);
    clock.now = new Date('2026-12-28T02:00:00Z'); // 7:30 in India
    expect(good('GET', '/api/menuitems')).toHaveLength(2);
  });
});

describe('bills and payments', () => {
  it('numbers the bills without a gap, also after a bill that was refused', () => {
    const { bill, call, order } = shop;
    expect(bill().invoiceNumber).toBe('INV/26-27/000001');
    const { orderId } = order();
    expect(message(call('POST', `/api/orders/${orderId}/bill`, { discountAmount: 56 }))).toEqual([400, 'The discount must be between 0 and the items total.']);
    expect(message(call('POST', `/api/orders/${orderId}/bill`, { discountAmount: 1, discountPercent: 1 }))).toEqual([400, 'Give a discount in percent or in rupees, not both.']);
    expect(message(call('POST', `/api/orders/${orderId}/bill`, { discountPercent: 101 }))).toEqual([400, 'The discount percent must be between 0 and 100.']);
    expect(message(call('POST', `/api/orders/${orderId}/bill`, { packingCharge: 501 }))).toEqual([400, 'The packing charge must be from 0 to 500.']);
    expect(shop.good('POST', `/api/orders/${orderId}/bill`, {}).invoiceNumber).toBe('INV/26-27/000002');
    expect(call('POST', `/api/orders/${orderId}/bill`, {})).toMatchObject({ status: 409, body: { code: 'already-billed', message: 'This order already has a bill.' } });
  });

  it('starts a new series on 1 April', () => {
    const { bill, clock } = shop;
    bill();
    clock.now = new Date('2027-04-01T06:00:00Z');
    expect(bill().invoiceNumber).toBe('INV/27-28/000001');
    expect([yearOf('2027-03-31'), yearOf('2027-04-01'), billNumber('A', 2099, 7), billNumber('INVB', 2026, 1234567)]).toEqual([2026, 2027, 'A/99-00/00000007', 'INVB/26-27/1234567']);
  });

  it('gives a discount and a packing charge', () => {
    expect(shop.bill({ discountPercent: 10, packingCharge: 5 })).toMatchObject({ itemsTotal: 55, discount: 5.5, packingCharge: 5, total: 55, roundOff: 0.5, lines: [{ discount: 2 }, { discount: 3.5 }, { chargeKind: 'Packing', amount: 5 }] });
  });

  it('takes cash and UPI together and completes the order when all is paid', () => {
    const { bill, good } = shop;
    const b = bill();
    const first = good('POST', `/api/bills/${b.id}/payments`, { method: 'Cash', amount: 30, tendered: 50, version: 1 });
    expect(first).toMatchObject({ status: 'Unpaid', amountPaid: 30, amountDue: 25, version: 2, payments: [{ change: 20 }] });
    expect(good('GET', `/api/orders/${b.orderId}`).status).toBe('Received');
    expect(good('GET', `/api/bills/${b.id}/upi`)).toEqual({ link: 'upi://pay?pa=chai@upi&pn=Chai&am=25.00&cu=INR&tn=INV%2F26-27%2F000001', amount: 25, upiId: 'chai@upi' });
    expect(good('POST', `/api/bills/${b.id}/payments`, { method: 'upi', amount: 25, version: 2 })).toMatchObject({ status: 'Paid', amountDue: 0, payments: [{ method: 'Cash' }, { method: 'Upi', tendered: null }] });
    expect(good('GET', `/api/orders/${b.orderId}`).status).toBe('Completed');
  });

  it.each([[{ amount: 0 }, 'Enter an amount above 0.'], [{ amount: 'x' }, 'Enter an amount above 0.'], [{ amount: 55.01 }, 'Only 55.00 is due on this bill.'], [{ method: 'Card' }, 'Choose Cash or UPI.'], [{ method: null }, 'Choose Cash or UPI.'],
    [{ tendered: 54 }, 'The cash received is less than the amount.'], [{ reference: 'x'.repeat(41) }, 'The reference can be at most 40 characters.'], [{ method: 'Waived' }, 'Take the payment first, then waive the small change that is left.']])('refuses the payment %j', (more, want) => {
    const b = shop.bill();
    expect(message(shop.payAll(b, more))).toEqual([400, want]);
    expect(shop.good('GET', `/api/bills/${b.id}`)).toMatchObject({ version: 1, payments: [] });
  });

  it('refuses a payment from an old screen, and a second payment of a paid bill', () => {
    const b = shop.bill();
    expect(message(shop.payAll(b, { version: 0 }))).toEqual([409, 'This bill was changed on another screen.']);
    expect(shop.payAll(b).status).toBe(200);
    expect(message(shop.payAll(b, { version: 2 }))).toEqual([400, 'This bill is already paid.']);
  });

  it('waives small change up to the limit', () => {
    const { bill, call, good } = shop;
    const b = bill();
    good('POST', `/api/bills/${b.id}/payments`, { method: 'Cash', amount: 49, version: 1 });
    expect(message(call('POST', `/api/bills/${b.id}/payments`, { method: 'Waived', amount: 6, version: 2 }))).toEqual([400, 'Only up to 5 rupees of small change can be waived.']);
    good('POST', `/api/bills/${b.id}/payments`, { method: 'Cash', amount: 4, version: 2 });
    expect(message(call('POST', `/api/bills/${b.id}/payments`, { method: 'Waived', amount: 1, version: 3 }))).toEqual([400, 'Waive exactly the amount still due.']);
    expect(good('POST', `/api/bills/${b.id}/payments`, { method: 'Waived', amount: 2, version: 3 }).status).toBe('Paid');
  });

  it('voids a bill with a reason, keeps it, and the order can be billed again with a new number', () => {
    const { bill, call, good } = shop;
    const b = bill();
    expect(message(call('POST', `/api/bills/${b.id}/void`, { reason: '', version: 1 }))).toEqual([400, 'Give a reason for voiding the bill.']);
    expect(good('POST', `/api/bills/${b.id}/void`, { reason: 'Wrong items', version: 1 })).toMatchObject({ status: 'Void', voidReason: 'Wrong items', amountDue: 0 });
    expect(message(call('POST', `/api/bills/${b.id}/void`, { reason: 'x', version: 2 }))).toEqual([400, 'This bill is already void.']);
    expect(message(shop.payAll(b, { version: 2 }))).toEqual([400, 'This bill is void.']);
    expect(good('POST', `/api/orders/${b.orderId}/bill`, {}).invoiceNumber).toBe('INV/26-27/000002');
    expect(good('GET', '/api/bills').map((x) => x.status)).toEqual(['Unpaid', 'Void']);
    expect(message(call('GET', '/api/bills?date=28-12-2026'))).toEqual([400, 'Use the date format yyyy-MM-dd.']);
  });

  it('keeps the shop on an old bill as it was', () => {
    const b = shop.bill();
    shop.good('PUT', '/api/admin/store', { restaurantName: 'New name', gstin: GSTIN });
    expect(shop.good('GET', `/api/bills/${b.id}`).store.restaurantName).toBe('Phone Chai');
    expect(shop.bill().store.restaurantName).toBe('New name');
  });

  it('makes a bill without GST, and asks for the GSTIN before a GST bill', async () => {
    const plain = await openShop({ gst: false });
    expect(plain.bill()).toMatchObject({ title: 'Bill', taxMode: 'None', cgst: 0, taxSummary: [], total: 55 });
    plain.good('PUT', '/api/admin/billing-settings', { taxMode: 'Regular', billPrefix: 'INV', paperWidth: 58, printLanguage: 'en' });
    expect(message(plain.call('POST', `/api/orders/${plain.order().orderId}/bill`, {}))).toEqual([400, 'Add your GSTIN in Store first, or set the tax mode to No GST.']);
  });

  it('bills dishes outside GST only on their own', () => {
    const beer = shop.dish('Beer', 200, { outsideGst: true });
    const mixed = shop.order([{ menuItemId: beer.id, quantity: 1 }, { menuItemId: shop.chai.id, quantity: 1 }]);
    expect(shop.call('POST', `/api/orders/${mixed.orderId}/bill`, {}).body.message).toContain('cannot be on a GST bill');
    expect(shop.bill({}, [{ menuItemId: beer.id, quantity: 1 }])).toMatchObject({ taxMode: 'None', total: 200, store: { gstin: null } });
  });

  it("asks for name and address on a GST bill of 50,000 or more, and takes the customer's GSTIN", () => {
    const { call, chai, dish, good, payAll } = shop;
    const cake = dish('Wedding cake', 60000);
    const b = shop.bill({}, [{ menuItemId: cake.id, quantity: 1 }]);
    expect(b.needsBuyerDetails).toBe(true);
    expect(payAll(b).body.message).toContain('Rs 50,000');
    const buyer = (body) => call('PUT', `/api/bills/${b.id}/buyer`, { version: 1, name: 'Asha', address: 'Vadodara', ...body });
    expect(message(buyer({ gstin: '123' }))).toEqual([400, 'Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM.']);
    expect(message(buyer({ gstin: GSTIN }))).toEqual([400, "This is your own GSTIN. Enter the customer's GSTIN."]);
    expect(message(buyer({ gstin: '27AAACC1206D1ZG', name: '' }))).toEqual([400, "A bill with the customer's GSTIN needs their name and address."]);
    const saved = good('PUT', `/api/bills/${b.id}/buyer`, { version: 1, gstin: '27aaacc1206d1zg', name: 'Asha', address: 'Vadodara' });
    expect(saved).toMatchObject({ buyerGstin: '27AAACC1206D1ZG', sac: '996331', needsBuyerDetails: false, version: 2 });
    expect(payAll(saved).body.status).toBe('Paid');
    expect(chai.id).toBeGreaterThan(0);
  });

  it('saves the mobile number for WhatsApp and counts the prints', () => {
    const b = shop.bill();
    expect(shop.good('PUT', `/api/bills/${b.id}/customer-phone`, { phone: '+91 98250-12345' }).customerPhone).toBe('9825012345');
    expect(message(shop.call('PUT', `/api/bills/${b.id}/customer-phone`, { phone: '12345' }))).toEqual([400, 'Enter a 10-digit mobile number.']);
    shop.good('POST', `/api/bills/${b.id}/printed`);
    expect(shop.good('POST', `/api/bills/${b.id}/printed`)).toEqual({ printCount: 2 });
  });
});

describe('menu and settings', () => {
  const errorsOf = (answer) => [answer.status, Object.keys(answer.body.errors)];
  it('refuses a dish or category that is not right, and saves nothing', () => {
    const { call, good, tea } = shop;
    const dish = (more) => call('POST', '/api/admin/menu/items', { name: 'Samosa', price: 15, categoryId: tea.id, taxRate: 5, ...more });
    expect(errorsOf(dish({ name: ' ' }))).toEqual([400, ['name']]);
    expect(errorsOf(dish({ price: -1 }))).toEqual([400, ['price']]);
    expect(errorsOf(dish({ price: 'x', taxRate: 7, categoryId: 99 }))).toEqual([400, ['price', 'taxrate', 'categoryid']]);
    expect(errorsOf(dish({ shortCode: 'A B' }))).toEqual([400, ['shortcode']]);
    expect(errorsOf(call('POST', '/api/admin/menu/categories', { name: 'Tea' }))).toEqual([400, ['name']]);
    expect(errorsOf(call('POST', '/api/admin/menu/categories', { name: 'B', availableFrom: '7' }))).toEqual([400, ['availablefrom']]);
    expect(errorsOf(call('POST', '/api/admin/menu/categories', { name: 'B', availableFrom: '07:00' }))).toEqual([400, ['availablefrom']]);
    expect(good('GET', '/api/admin/menu/items')).toHaveLength(2);
    expect(dish({ shortCode: 's1' }).body.shortCode).toBe('S1');
    expect(dish({ name: 'Other', shortCode: 'S1' }).body.errors.shortcode).toEqual(['Short code S1 is already used by Samosa.']);
  });

  it('removes a dish from the menu but not from old bills', () => {
    const { bill, call, chai, good } = shop;
    const b = bill();
    expect(call('DELETE', `/api/admin/menu/items/${chai.id}`).status).toBe(204);
    expect(call('DELETE', `/api/admin/menu/items/${chai.id}`).status).toBe(404);
    expect(good('GET', '/api/menuitems').map((i) => i.name)).toEqual(['Vada Pav']);
    expect(good('GET', `/api/bills/${b.id}`).lines[0].itemName).toBe('Masala Chai');
  });

  it('allows 24 favourites', () => {
    const { call, dish, good } = shop;
    const all = Array.from({ length: 25 }, (_, i) => dish(`Dish ${i}`, 10).id);
    all.slice(0, 24).forEach((id) => good('PUT', `/api/admin/menu/items/${id}/favorite`, { isFavorite: true }));
    expect(call('PUT', `/api/admin/menu/items/${all[24]}/favorite`, { isFavorite: true }).body.message).toContain('up to 24');
  });

  it('checks the shop and billing details', () => {
    const { call } = shop;
    expect(errorsOf(call('PUT', '/api/admin/store', { restaurantName: '', gstin: 'x', fssai: '1' }))).toEqual([400, ['restaurantname', 'gstin', 'fssai']]);
    expect(errorsOf(call('PUT', '/api/admin/billing-settings', { taxMode: 'x', billPrefix: 'LONG', upiId: 'x', paperWidth: 1, printLanguage: 'fr', smallChangeLimit: 21 })))
      .toEqual([400, ['taxmode', 'billprefix', 'upiid', 'paperwidth', 'printlanguage', 'smallchangelimit']]);
  });

  it('saves nothing at all when something breaks in the middle', () => {
    const { bill, call, db, errors, good, order } = shop;
    bill();
    const { orderId } = order();
    const run = db.run;
    db.run = (sql, params) => { if (sql.startsWith('INSERT INTO bill_line')) throw new Error('disk full'); run(sql, params); };
    expect(call('POST', `/api/orders/${orderId}/bill`, {})).toMatchObject({ status: 500, body: { message: expect.stringContaining('Nothing was saved') } });
    db.run = run;
    expect(errors).toHaveLength(1);
    expect(good('POST', `/api/orders/${orderId}/bill`, {}).invoiceNumber).toBe('INV/26-27/000002');
  });
});
