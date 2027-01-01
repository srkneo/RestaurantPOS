// OFFA19: the addresses of the grocery counter (Modules/Retail). engine.js puts them behind its own; :n is a number, :code a text.
import { stopIfMoved } from '../backup.js';
import * as shelf from './shelf.js';
import * as lists from './productLists.js';
import * as counter from './counter.js';
import * as drawer from './drawer.js';
import * as book from './creditBook.js';
import * as shelfStock from './shelfStock.js';
import * as supply from './supplierBills.js';
import { matchBill, rememberNames } from './billNames.js';
import * as take from './stockTakes.js';
import * as po from './purchaseOrders.js';
import * as back from './returns.js';
import * as reports from './groceryReports.js';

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
  ['GET', '/api/retail/starter', ({ db }) => ok(lists.starterGroups(db))],
  ['GET', '/api/retail/starter/:code', (key) => ok(lists.starterItems(key))],
  ['POST', '/api/retail/starter/import', ({ db, body }) => ok(lists.addStarter(db, body))],
  ['GET', '/api/retail/products/import/sample.csv', () => ok(lists.importSample())],
  ['POST', '/api/retail/products/import', ({ db, query, body, now }) => ok(lists.importProducts(db, query, body, now))],
  ['GET', '/api/retail/products/price-sheet.csv', ({ db, query }) => ok(lists.priceSheet(db, query))],
  ['POST', '/api/retail/products/price-sheet', ({ db, body }) => ok(lists.savePrices(db, body))],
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

  ['GET', '/api/retail/purchases', ({ db, query }) => ok(supply.purchases(db, query))],
  ['POST', '/api/retail/purchases', sells(({ db, body, now }) => ok(supply.addPurchase(db, body, now), 201))],
  ['GET', '/api/retail/purchases/:n', (id, { db }) => ok(supply.purchase(db, id))],
  ['POST', '/api/retail/purchases/:n/cancel', sells((id, { db, body, now }) => ok(supply.cancelPurchase(db, id, body, now)))],
  ['POST', '/api/retail/purchases/photo', ({ db, body, now }) => ok(matchBill(db, body, now))],
  ['POST', '/api/retail/purchases/photo/names', ({ db, body }) => { rememberNames(db, body); return none; }],
  ['GET', '/api/retail/batches', ({ db, query, now }) => ok(supply.expiry(db, query, now))],
  ['POST', '/api/retail/batches', sells(({ db, body, now }) => ok(supply.addBatch(db, body, now), 201))],
  ['GET', '/api/retail/batches/product/:n', (id, { db, now }) => ok(supply.batchesOf(db, id, now))],
  ['POST', '/api/retail/batches/:n/write-off', sells((id, { db, body, now }) => ok(supply.writeOff(db, id, body, now)))],
  ['DELETE', '/api/retail/batches/:n', (id, { db }) => { supply.removeBatch(db, id); return none; }],

  ['GET', '/api/retail/stock-takes', ({ db }) => ok(take.takes(db))],
  ['POST', '/api/retail/stock-takes', sells(({ db, body, now }) => ok(take.startTake(db, body, now), 201))],
  ['GET', '/api/retail/stock-takes/current', ({ db }) => { const open = take.currentTake(db); return open ? ok(open) : none; }],
  ['GET', '/api/retail/stock-takes/:n', (id, { db }) => ok(take.oneTake(db, id))],
  ['GET', '/api/retail/stock-takes/:n/missing', (id, { db }) => ok(take.missingIn(db, id))],
  ['POST', '/api/retail/stock-takes/:n/scan', (id, { db, body }) => ok(take.scan(db, id, body))],
  ['PUT', '/api/retail/stock-takes/:n/products/:n', (id, product, { db, body }) => ok(take.setCount(db, id, product, body))],
  ['DELETE', '/api/retail/stock-takes/:n/counts/:n', (id, count, { db }) => ok(take.undoCount(db, id, count))],
  ['POST', '/api/retail/stock-takes/:n/post', sells((id, { db, body, now }) => ok(take.postTake(db, id, body, now)))],
  ['POST', '/api/retail/stock-takes/:n/cancel', (id, { db }) => ok(take.cancelTake(db, id))],

  ['GET', '/api/retail/purchase-orders', ({ db, query }) => ok(po.orderList(db, query))],
  ['POST', '/api/retail/purchase-orders', ({ db, body, now }) => ok(po.saveOrder(db, body, now), 201)],
  ['GET', '/api/retail/purchase-orders/suggest', ({ db, query }) => ok(po.suggest(db, query))],
  ['GET', '/api/retail/purchase-orders/:n', (id, { db }) => ok(po.order(db, id))],
  ['PUT', '/api/retail/purchase-orders/:n', (id, { db, body, now }) => ok(po.saveOrder(db, body, now, id))],
  ['POST', '/api/retail/purchase-orders/:n/send', (id, { db, now }) => ok(po.sendOrder(db, id, now))],
  ['POST', '/api/retail/purchase-orders/:n/receive', sells((id, { db, body, now }) => ok(po.receive(db, id, body, now), 201))],
  ['POST', '/api/retail/purchase-orders/:n/close', (id, { db, now }) => ok(po.closeOrder(db, id, now))],

  ['GET', '/api/retail/khata/reminders', ({ db }) => ok(book.reminders(db))],
  ['GET', '/api/retail/khata/customers/:n/reminder', (id, { db }) => ok(book.reminder(db, id))],
  ['POST', '/api/retail/khata/customers/:n/reminded', (id, { db, now }) => ok(book.markReminded(db, id, now))],

  ['GET', '/api/retail/returns', ({ db }) => ok(back.returns(db))],
  ['GET', '/api/retail/returns/bill/:n', (number, { db, query, now }) => ok(back.billToReturn(db, number, query, now))],
  ['POST', '/api/retail/returns/bill/:n', sells((number, { db, query, body, now }) => ok(back.takeBack(db, number, query, body, now), 201))],
  ['GET', '/api/retail/returns/:n/credit-note', (id, { db }) => ok(back.creditNote(db, id))],
  ['GET', '/api/retail/returns/credit-notes/csv', ({ db, query, now }) => ok(back.creditNotesCsv(db, query, now))],

  ['GET', '/api/retail/reports/sales', ({ db, query, now }) => ok(reports.salesReport(db, query, now))],
  ['GET', '/api/retail/reports/gst.csv', ({ db, query, now }) => ok(reports.gstCsv(db, query, now))],
  ['GET', '/api/retail/reports/stock-value', ({ db }) => ok(reports.stockValue(db))],
  ['GET', '/api/retail/reports/cashiers', ({ db, query, now }) => ok(reports.cashiers(db, query, now))],
  ['GET', '/api/retail/voids', ({ db, query, now }) => ok(reports.voids(db, query, now))],
  ['GET', '/api/retail/wastage', ({ db, query, now }) => ok(reports.wastage(db, query, now))],
  ['GET', '/api/retail/wastage/csv', ({ db, query, now }) => ok(reports.wastageCsv(db, query, now))],
];
