// OFFA19: the addresses of the grocery counter (Modules/Retail). engine.js puts them behind its own; :n is a number, :code a text.
import { stopIfMoved } from '../backup.js';
import * as shelf from './shelf.js';
import * as counter from './counter.js';
import * as drawer from './drawer.js';
import * as book from './creditBook.js';
import * as shelfStock from './shelfStock.js';

const ok = (body, status = 200) => ({ status, body });
const none = { status: 204, body: null };
const sells = (answer) => (...args) => { stopIfMoved(args.at(-1).db); return answer(...args); };

export const GROCERY = [
  ['GET', '/api/retail/products', ({ db, query, now }) => ok(shelf.products(db, query, now))],
  ['POST', '/api/retail/products', ({ db, body }) => ok(shelf.saveProduct(db, body), 201)],
  ['GET', '/api/retail/products/:n', (id, { db, now }) => ok(shelf.product(db, id, now))],
  ['PUT', '/api/retail/products/:n', (id, { db, body }) => ok(shelf.saveProduct(db, body, id))],
  ['GET', '/api/retail/products/code/:code', (code, { db, now }) => ok(shelf.scanned(db, code, now))],
  ['GET', '/api/retail/products/scale/:code', (code, { db, now }) => ok(shelf.scaleLabel(db, code, now))],
  ['GET', '/api/retail/settings', ({ db }) => ok(shelf.settings(db))],
  ['PUT', '/api/retail/settings', ({ db, body }) => ok(shelf.saveSettings(db, body))],
  ['GET', '/api/retail/store', ({ db }) => ok(shelf.shopDetails(db))],
  ['GET', '/api/retail/store/upi-qr.svg', ({ db, query, qr }) => ok({ svg: qr(shelf.upiCode(db, query)) })],
  ['GET', '/api/retail/discounts', ({ db, query }) => ok(shelf.discounts(db, query))],
  ['POST', '/api/retail/discounts', ({ db, body }) => ok(shelf.saveDiscount(db, body), 201)],
  ['PUT', '/api/retail/discounts/:n', (id, { db, body }) => ok(shelf.saveDiscount(db, body, id))],
  ['GET', '/api/retail/offers', ({ db, query }) => ok(shelf.offers(db, query))],
  ['POST', '/api/retail/offers', ({ db, body }) => ok(shelf.saveOffer(db, body), 201)],
  ['PUT', '/api/retail/offers/:n', (id, { db, body }) => ok(shelf.saveOffer(db, body, id))],
  ['GET', '/api/retail/price-rules', ({ db, query, now }) => ok(shelf.rules(db, query, now))],
  ['GET', '/api/retail/price-rules/groups', ({ db }) => ok(shelf.groups(db))],
  ['POST', '/api/retail/price-rules', ({ db, body, now }) => ok(shelf.saveRule(db, body, now), 201)],
  ['PUT', '/api/retail/price-rules/:n', (id, { db, body, now }) => ok(shelf.saveRule(db, body, now, id))],

  ['POST', '/api/retail/sales/quote', ({ db, body, now }) => ok(counter.quote(db, body, now))],
  ['POST', '/api/retail/sales', sells(({ db, body, now }) => ok(counter.saveSale(db, body, now)))],
  ['GET', '/api/retail/sales/held', ({ db }) => ok(counter.held(db))],
  ['GET', '/api/retail/sales/:n', (id, { db }) => ok(counter.sale(db, id))],
  ['DELETE', '/api/retail/sales/:n', (id, { db, body, now }) => { counter.removeHeld(db, id, body, now); return none; }],
  ['POST', '/api/retail/sales/:n/payment', sells((id, { db, body, now }) => ok(counter.changePayment(db, id, body, now)))],
  ['POST', '/api/retail/voids', ({ db, body, now }) => ok(counter.takeOff(db, body, now), 201)],

  ['GET', '/api/retail/shifts/current', ({ db }) => ok(drawer.current(db))],
  ['POST', '/api/retail/shifts/open', sells(({ db, body, now }) => ok(drawer.open(db, body, now)))],
  ['POST', '/api/retail/shifts/current/close', sells(({ db, body, now }) => ok(drawer.closeMine(db, body, now)))],
  ['POST', '/api/retail/shifts/current/cash', sells(({ db, body, now }) => ok(drawer.moveCash(db, body, now)))],
  ['GET', '/api/retail/shifts', ({ db, query, now }) => ok(drawer.shifts(db, query, now))],
  ['GET', '/api/retail/shifts/:n/report', (id, { db }) => ok(drawer.reportOf(db, id))],
  ['POST', '/api/retail/shifts/:n/close', sells((id, { db, body, now }) => ok(drawer.closeOther(db, id, body, now)))],

  ['GET', '/api/retail/khata/customers', ({ db, query }) => ok(book.customers(db, query))],
  ['POST', '/api/retail/khata/customers', ({ db, body }) => ok(book.saveCustomer(db, body), 201)],
  ['GET', '/api/retail/khata/customers/:n', (id, { db }) => ok(book.customer(db, id))],
  ['PUT', '/api/retail/khata/customers/:n', (id, { db, body }) => ok(book.saveCustomer(db, body, id))],
  ['POST', '/api/retail/khata/customers/:n/payments', sells((id, { db, body, now }) => ok(book.pay(db, id, body, now)))],
  ['POST', '/api/retail/khata/payments/:n/take-back', sells((id, { db, body, now }) => ok(book.takeBack(db, id, body, now)))],

  ['GET', '/api/retail/stock', ({ db, query }) => ok(shelfStock.stock(db, query))],
  ['GET', '/api/retail/stock/:n/moves', (id, { db }) => ok(shelfStock.moves(db, id))],
  ['POST', '/api/retail/stock/:n/count', sells((id, { db, body, now }) => ok(shelfStock.count(db, id, body, now)))],
  ['POST', '/api/retail/stock/:n/damage', sells((id, { db, body, now }) => ok(shelfStock.damage(db, id, body, now)))],
  ['PUT', '/api/retail/stock/:n/reorder', (id, { db, body }) => ok(shelfStock.reorder(db, id, body))],
];
