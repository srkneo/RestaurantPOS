// OFFA1b (owner, 28 Dec 2026): the POS on one Android phone, without a PC and without internet. The screens stay the same: this engine answers
// their /api calls on the phone with the same addresses, answers and messages as the server. handle() never throws; each call is one transaction.
import { bad, Refusal } from './refuse.js';
import { prepare, read } from './store.js';
import * as shop from './shop.js';
import * as menu from './menu.js';
import * as menuCards from './menuCards.js';
import * as options from './options.js';
import * as combos from './combos.js';
import * as pictures from './pictures.js';
import * as orders from './orders.js';
import * as bills from './bills.js';
import * as khata from './khata.js';
import * as guests from './guests.js';
import * as credit from './credit.js';
import * as offers from './offers.js';
import * as stock from './stock.js';
import * as tables from './tables.js';
import * as settings from './settings.js';
import * as advance from './advance.js';
import * as bookings from './reservations.js';
import { importMenu, scanned } from './menuImport.js';
import * as kitchen from './kitchen.js';
import * as till from './till.js';
import { dayReport } from './dayReport.js';
import * as reports from './reports.js';
import { analysis } from './analysis.js';
import * as people from './owner.js';
import * as staff from './staff.js';
import * as paid from './licence.js';
import * as support from './support.js';
import * as links from './billLinks.js';
import * as guestLinks from './guestLinks.js';
import { GROCERY } from './grocery/routes.js';
import { log, startLog } from './audit.js';
import { backupNeeds, finishImport, isMoved, markMoved, sellHereAgain, stopIfMoved } from './backup.js';

const ok = (body, status = 200) => ({ status, body });
const none = { status: 204, body: null };
const capabilities = ['advance-orders', 'sell-by-weight', 'combos', 'shifts', 'expenses', 'due', 'credit-notes', 'tips', 'loyalty', 'offers', 'stock', 'recipes', 'feedback'];
// A grocery shop has its own counter, products and stock (Modules/Platform/OutletTypes.cs).
const grocery = ['simple-counter', 'shifts', 'expenses', 'retail'];
const isGrocery = (db) => read(db, 'set-up')?.type === 'grocery';
const capabilitiesOf = (db) => (isGrocery(db) ? grocery : [...capabilities, ...(shop.counterSettings(db).dineInEnabled ? ['tables', 'reservations'] : ['simple-counter']), ...(kitchen.kitchenOn(db) ? ['kitchen-screen', 'tokens'] : [])]);
const notHere = (name, capability) => () => ok({ message: `${name} is not in the phone version.`, capability }, 403);

const noTables = notHere('Tables', 'tables');
const noFeedback = notHere('Feedback', 'feedback');
const placed = (order) => ok({ message: 'Order placed', orderId: order.id, tokenNumber: order.token, version: order.version });

// [method, address, answer]. :n is a number and comes first in the arguments, then { db, body, query, now }.
const ROUTES = [
  ['GET', '/api/phone', ({ db, session, now }) => ok(people.phoneState(db, session, now))],
  ['POST', '/api/phone/setup', ({ db, body, session, now }) => { people.setUp(db, body, session, now); return ok({ ok: true }, 201); }],
  ['POST', '/api/phone/unlock', ({ db, body, session, now }) => people.unlock(db, body, session, now)],
  ['POST', '/api/phone/finger', ({ db, session }) => { people.fingerOpen(db, session); return ok({ ok: true }); }],
  ['PUT', '/api/phone/finger', ({ db, body, session }) => { people.setFinger(db, body, session); return ok({ ok: true }); }],
  ['PUT', '/api/phone/pin', ({ db, body, session }) => { people.newPin(db, body, session); return ok({ ok: true }); }],
  ['GET', '/api/phone/backup', ({ db }) => ok(backupNeeds(db))],
  ['POST', '/api/phone/moved', ({ db, now }) => { markMoved(db, now); return ok({ ok: true }); }],
  ['DELETE', '/api/phone/moved', ({ db }) => { sellHereAgain(db); return ok({ ok: true }); }],
  ['GET', '/api/phone/kitchen', ({ db, now }) => ok({ on: kitchen.kitchenOn(db), ...kitchen.kitchenOrders(db, now) })],
  ['PUT', '/api/phone/kitchen', ({ db, body, now }) => ok(kitchen.setKitchen(db, body, now))],
  ['PUT', '/api/phone/kitchen/:n', (id, { db, body, now }) => ok(kitchen.kitchenStep(db, id, body, now))],
  ['POST', '/api/auth/logout', ({ session }) => { session.set(false); return none; }],
  ['GET', '/api/auth/me', ({ db }) => { const me = staff.user(db); return ok({ email: null, displayName: me.name, isDevice: false, roles: [me.role], tenantId: '1', outletId: '1' }); }],
  ['GET', '/api/me/capabilities', ({ db }) => ok({ capabilities: capabilitiesOf(db) })],
  ['GET', '/api/licence/status', () => ok({ state: 'Active', locked: false, customer: null, plan: null, leaseUntil: null, paidUntil: null, message: null, required: false })],
  ['GET', '/api/licence/backups', () => ok({ available: false, checkedAt: null, backupAt: null, lastCopiedAt: null, target: null, result: null, message: null, warning: false, requested: false, everyDays: null, cloud: null, cloudState: null, cloudCopiedAt: null })],
  ['GET', '/api/about', ({ db }) => ok(support.about(db))],
  // OFFA20f: the lines go to our server when there is internet (install.js).
  ['GET', '/api/feedback', ({ db }) => ok(support.feedback(db, staff.user(db)))],
  ['POST', '/api/feedback', ({ db, body, now }) => ok({ id: support.writeFeedback(db, body, staff.user(db), now), sent: false })],
  ['GET', '/api/admin/shop-printer', () => ({ status: 404, body: null })],
  ['GET', '/api/admin/review-link', ({ db }) => ok(shop.reviewLink(db))],
  ['PUT', '/api/admin/review-link', ({ db, body }) => ok(shop.saveReviewLink(db, body))],
  ['GET', '/api/review-qr.svg', ({ db, qr }) => { const { reviewUrl } = shop.reviewLink(db); return reviewUrl ? ok({ svg: qr(reviewUrl) }) : { status: 404, body: null }; }],
  // OFFA20c: the guest reads the bill and gives stars on our website; the stars come back (install.js).
  ['GET', '/api/admin/feedback-setting', ({ db }) => (isGrocery(db) ? noFeedback() : ok(links.feedbackSetting(db)))],
  ['PUT', '/api/admin/feedback-setting', ({ db, body }) => (isGrocery(db) ? noFeedback() : ok(links.saveFeedbackSetting(db, body)))],
  ['GET', '/api/admin/feedback', ({ db }) => ok(guestLinks.ratings(db))],
  ['GET', '/api/admin/feedback.csv', ({ db }) => ok(guestLinks.ratingsCsv(db))],
  ['GET', '/api/bills/:n/feedback-link', (id, { db }) => ok(guestLinks.feedbackLink(db, id))],
  ['GET', '/api/bills/:n/feedback-qr.svg', (id, { db, qr }) => ok(guestLinks.guestQr(db, id, 'feedback', qr))],
  ['GET', '/api/bills/:n/bill-qr.svg', (id, { db, qr }) => ok(guestLinks.guestQr(db, id, 'billLink', qr))],
  ['GET', '/api/phone/licence', ({ db, now }) => ok(paid.licence(db, now))],
  ['GET', '/api/admin/audit', ({ db, query }) => ok(log(db, query))],
  ['GET', '/api/phone/staff', ({ db }) => ok(staff.people(db))],
  ['POST', '/api/phone/staff', ({ db, body }) => ok(staff.savePerson(db, body), 201)],
  ['PUT', '/api/phone/staff/:n', (id, { db, body }) => ok(staff.savePerson(db, body, id))],
  ['POST', '/api/approvals', ({ db, body, now }) => ok(staff.approveReprint(db, body, now))],
  ['GET', '/api/admin/discount-limit', ({ db }) => ok(staff.discountLimit(db))],
  ['PUT', '/api/admin/discount-limit', ({ db, body }) => ok(staff.saveDiscountLimit(db, body))],
  ['GET', '/api/admin/approval-rules', ({ db }) => ok(staff.approvalRules(db))],
  ['PUT', '/api/admin/approval-rules', ({ db, body }) => ok(staff.saveApprovalRules(db, body))],
  ['GET', '/api/store', ({ db }) => { const s = shop.store(db); return ok({ restaurantName: s.restaurantName, outletName: s.outletName, hasLogo: pictures.hasLogo(db) }); }],
  ['GET', '/api/store/settings', ({ db }) => ok(settings.settings(db))],
  ['GET', '/api/admin/settings', ({ db }) => ok(settings.settings(db))],
  ['PUT', '/api/admin/settings', ({ db, body }) => ok(settings.saveSettings(db, body))],
  ['GET', '/api/admin/settings/outlet-type', ({ db }) => ok(settings.outletType(db))],
  ['GET', '/api/print-settings', ({ db }) => ok(shop.printSettings(db))],
  ['GET', '/api/print/shop-printer', () => ok({ available: false })],
  ['GET', '/api/admin/store', ({ db }) => ok(shop.storeProfile(db))],
  ['PUT', '/api/admin/store', ({ db, body }) => ok(shop.saveStore(db, body))],
  ['GET', '/api/admin/billing-settings', ({ db }) => ok(shop.billing(db))],
  ['PUT', '/api/admin/billing-settings', ({ db, body }) => ok(shop.saveBilling(db, body))],
  ['GET', '/api/tables', ({ db, now }) => (shop.counterSettings(db).dineInEnabled ? ok(tables.tableBoard(db, now)) : noTables())],
  ['POST', '/api/tables/:n/clear', (id, { db, now }) => { tables.clearTable(db, id, now); return ok(null); }],
  ['GET', '/api/admin/tables', ({ db }) => ok(tables.allTables(db))],
  ['POST', '/api/admin/tables', ({ db, body }) => ok(tables.saveTable(db, body), 201)],
  ['PUT', '/api/admin/tables/:n', (id, { db, body }) => ok(tables.saveTable(db, body, id))],
  ['DELETE', '/api/admin/tables/:n', (id, { db }) => { tables.removeTable(db, id); return none; }],
  ['GET', '/api/advance-orders/settings', ({ db }) => ok(advance.advanceSettings(db))],
  ['PUT', '/api/advance-orders/settings', ({ db, body }) => ok(advance.saveAdvanceSettings(db, body))],
  ['GET', '/api/advance-orders', ({ db, query, now }) => ok(advance.advanceOrders(db, query, now))],
  ['POST', '/api/advance-orders', ({ db, body, now }) => { stopIfMoved(db); return ok(advance.book(db, body, now), 201); }],
  ['POST', '/api/advance-orders/:n/payments', (id, { db, body, now }) => { stopIfMoved(db); return ok(advance.payAdvance(db, id, body, now)); }],
  ['POST', '/api/advance-orders/:n/cancel', (id, { db, body }) => ok(advance.cancelAdvance(db, id, body))],
  ['POST', '/api/advance-orders/:n/release', (id, { db, body, now }) => { stopIfMoved(db); return ok(advance.releaseNow(db, id, body, now)); }],
  ['GET', '/api/reservations', ({ db, query, now }) => ok(bookings.reservationsOf(db, query.date, now))],
  ['GET', '/api/reservations/upcoming', ({ db, query, now }) => ok(bookings.upcoming(db, query, now))],
  ['POST', '/api/reservations', ({ db, body, now }) => ok(bookings.addReservation(db, body, now), 201)],
  ['PUT', '/api/reservations/:n', (id, { db, body, now }) => ok(bookings.changeReservation(db, id, body, now))],
  ['POST', '/api/reservations/:n/status', (id, { db, body }) => ok(bookings.setReservation(db, id, body))],

  ['GET', '/api/menus', ({ db }) => ok(menuCards.posMenus(db))],
  ['GET', '/api/admin/menus', ({ db }) => ok(menuCards.cards(db))],
  ['POST', '/api/admin/menus', ({ db, body }) => ok(menuCards.saveCard(db, body), 201)],
  ['PUT', '/api/admin/menus/default', ({ db, body }) => ok(menuCards.setDefault(db, body))],
  ['PUT', '/api/admin/menus/:n', (id, { db, body }) => ok(menuCards.saveCard(db, body, id))],
  ['DELETE', '/api/admin/menus/:n', (id, { db }) => { menuCards.removeCard(db, id); return none; }],
  ['GET', '/api/menuitems', ({ db, query, now }) => {
    const only = query.menuId ? menuCards.categoriesOf(db, query.menuId) : null;
    return ok(menu.sellable(db, now).filter((i) => !only || only.includes(i.categoryId)));
  }],
  ['GET', '/api/admin/menu/sync', () => ok({ managedByCloud: false, version: null, syncedAt: null, error: null })],
  ['GET', '/api/admin/menu/stations', ({ db }) => ok(menu.stations(db, true))],
  ['POST', '/api/admin/menu/stations', ({ db, body }) => ok(menu.saveStation(db, body), 201)],
  ['PUT', '/api/admin/menu/stations/:n', (id, { db, body }) => ok(menu.saveStation(db, body, id))],
  ['GET', '/api/stations', ({ db }) => ok(menu.stations(db))],
  ['GET', '/api/admin/menu/categories', ({ db }) => ok(menu.categories(db))],
  ['POST', '/api/admin/menu/categories', ({ db, body }) => ok(menu.saveCategory(db, body), 201)],
  ['PUT', '/api/admin/menu/categories/:n', (id, { db, body }) => ok(menu.saveCategory(db, body, id))],
  ['GET', '/api/admin/menu/items', ({ db }) => ok(menu.items(db))],
  ['POST', '/api/admin/menu/items', ({ db, body }) => ok(menu.saveItem(db, body), 201)],
  ['PUT', '/api/admin/menu/items/:n', (id, { db, body }) => ok(menu.saveItem(db, body, id))],
  ['PUT', '/api/admin/menu/items/:n/availability', (id, { db, body }) => ok(menu.setAvailable(db, id, body.isAvailable))],
  ['PUT', '/api/admin/menu/items/:n/favorite', (id, { db, body }) => ok(menu.setFavorite(db, id, body.isFavorite))],
  ['GET', '/api/admin/menu/items/:n/combo', (id, { db }) => ok(combos.combo(db, id))],
  ['PUT', '/api/admin/menu/items/:n/combo', (id, { db, body }) => ok(combos.saveCombo(db, id, body))],
  // Pictures: { image, type }, base64. In the app the page sends and gets real files (install.js).
  ['GET', '/api/menu/items/:n/photo', (id, { db }) => ok(pictures.photo(db, id))],
  ['PUT', '/api/admin/menu/items/:n/photo', (id, { db, body, now }) => ok(pictures.savePhoto(db, id, body, now))],
  ['DELETE', '/api/admin/menu/items/:n/photo', (id, { db }) => { pictures.removePhoto(db, id); return none; }],
  // OFFA20a: online.js asks our server; the engine says who may and keeps the photo.
  ['GET', '/api/admin/menu/photo-search', ({ query }) => { const { length } = (query.q ?? '').trim(); if (length < 2 || length > 60) bad('Enter 2 to 60 characters to search photos.'); return ok([]); }],
  ['POST', '/api/admin/menu/items/:n/photo/pixabay', (id, { db, body, now }) => ok(pictures.savePixabay(db, id, body, now))],
  ['GET', '/api/store/logo', ({ db }) => ok(pictures.logo(db))],
  ['POST', '/api/admin/store/logo', ({ db, body, now }) => { pictures.saveLogo(db, body, now); return none; }],
  ['DELETE', '/api/admin/store/logo', ({ db }) => { pictures.removeLogo(db); return none; }],
  ['GET', '/api/admin/menu/items/:n/options', (id, { db }) => ok(options.itemOptions(db, id))],
  ['PUT', '/api/admin/menu/items/:n/options', (id, { db, body }) => ok(options.saveOptions(db, id, body))],
  ['GET', '/api/admin/menu/items/:n/addon-groups', (id, { db }) => ok(options.groupsOnItem(db, id))],
  ['PUT', '/api/admin/menu/items/:n/addon-groups', (id, { db, body }) => ok(options.putGroupsOnItem(db, id, body))],
  ['GET', '/api/admin/menu/addon-groups', ({ db }) => ok(options.groups(db))],
  ['GET', '/api/admin/menu/addon-groups/:n', (id, { db }) => ok(options.group(db, id))],
  ['POST', '/api/admin/menu/addon-groups', ({ db, body }) => ok(options.saveGroup(db, body), 201)],
  ['PUT', '/api/admin/menu/addon-groups/:n', (id, { db, body }) => ok(options.saveGroup(db, body, id))],
  ['DELETE', '/api/admin/menu/addon-groups/:n', (id, { db }) => { options.removeGroup(db, id); return none; }],
  ['DELETE', '/api/admin/menu/items/:n', (id, { db }) => { menu.removeItem(db, id); return none; }],

  ['GET', '/api/orders', ({ db, query, now }) => ok(orders.ordersOf(db, query.date, now))],
  ['POST', '/api/orders', ({ db, body, now }) => { stopIfMoved(db); paid.stopIfEnded(db, now); staff.allowOpenItems(db, body, now); return placed(orders.createOrder(db, body, now)); }],
  ['GET', '/api/orders/last-address', ({ db, query }) => { const last = orders.lastAddress(db, query.phone); return last ? ok(last) : none; }],
  ['GET', '/api/orders/:n', (id, { db }) => ok(orders.orderDto(db, orders.orderOf(db, id)))],
  ['POST', '/api/orders/:n/items', (id, { db, body, now }) => { staff.allowOpenItems(db, body, now); return ok(orders.changeLines(db, id, body, now)); }],
  ['POST', '/api/orders/:n/add-items', (id, { db, body, now }) => { staff.allowOpenItems(db, body, now); return ok(bills.addToOrder(db, id, body, now)); }],
  ['POST', '/api/orders/:n/complimentary', (id, { db, body, now }) => ok(bills.complimentary(db, id, body, now))],
  ['PUT', '/api/orders/:n/status', (id, { db, body, now }) => {
    // Cooking steps belong to the kitchen; a cashier only says that the food is at the table or with the customer.
    if (staff.user(db).role === 'cashier' && !['Served', 'Completed'].includes(body.status)) return { status: 403, body: null };
    orders.setStatus(db, id, body.status, body.version, now);
    return ok(null);
  }],
  ['POST', '/api/orders/:n/move', (id, { db, body, now }) => ok(tables.moveOrder(db, id, body, now))],
  ['POST', '/api/orders/:n/move-items', (id, { db, body, now }) => ok(tables.moveItems(db, id, body, now))],
  ['POST', '/api/orders/:n/merge', (id, { db, body }) => ok(tables.mergeOrders(db, id, body))],
  ['POST', '/api/orders/:n/split', (id, { db, body, now }) => ok(tables.splitOrder(db, id, body, now))],
  ['POST', '/api/orders/:n/done', (id, { db, now }) => ok(kitchen.handedOver(db, id, now))],
  ['POST', '/api/tokens/:n/call', (id, { db, now }) => ok(orders.callToken(db, id, now))],
  ['POST', '/api/orders/:n/cancel', (id, { db, body }) => ok(orders.cancelOrder(db, id, body))],
  ['GET', '/api/orders/:n/bill', (id, { db }) => ok(bills.billOfOrder(db, id))],
  ['POST', '/api/orders/:n/bill', (id, { db, body, now }) => { stopIfMoved(db); return ok(bills.createBill(db, id, body, now), 201); }],

  ['GET', '/api/bills', ({ db, query, now }) => ok(bills.billsOf(db, query.date, now))],
  ['GET', '/api/bills/find', ({ db, query }) => ok(bills.findBills(db, query.q))],
  ['GET', '/api/bills/:n', (id, { db }) => ok(bills.billDto(db, bills.billOf(db, id)))],
  ['POST', '/api/bills/:n/payments', (id, { db, body, now }) => { stopIfMoved(db); return ok(bills.pay(db, id, body, now)); }],
  ['POST', '/api/bills/:n/payments/:n/method', (id, paymentId, { db, body, now }) => ok(bills.changeMethod(db, id, paymentId, body, now))],
  ['GET', '/api/bills/:n/shares', (id, { db, query }) => ok(bills.shares(db, id, query))],
  ['POST', '/api/bills/:n/void', (id, { db, body, now }) => { stopIfMoved(db); return ok(bills.voidBill(db, id, body, now)); }],
  ['PUT', '/api/bills/:n/customer-phone', (id, { db, body }) => ok(bills.setPhone(db, id, body))],
  ['PUT', '/api/bills/:n/buyer', (id, { db, body }) => ok(bills.setBuyer(db, id, body))],
  ['POST', '/api/bills/:n/printed', (id, { db }) => ok(bills.printed(db, id))],
  ['GET', '/api/bills/:n/upi-qr.svg', (id, { db, qr }) => ok(bills.upiQr(db, id, qr))],
  ['GET', '/api/bills/:n/qr-texts', (id, { db }) => ok(bills.qrTexts(db, id, guestLinks.guestAddresses(db, id)))],
  ['GET', '/api/bills/:n/upi', (id, { db }) => ok(bills.upiLink(db, id))],

  ['POST', '/api/bills/:n/credit-note', (id, { db, body, now }) => { stopIfMoved(db); return ok(credit.addCreditNote(db, id, body, now), 201); }],
  ['GET', '/api/credit-notes/:n', (id, { db }) => ok(credit.creditNote(db, id))],
  ['GET', '/api/credit-notes', ({ db, query, now }) => ok(credit.creditNotesOf(db, query.date, now))],
  ['POST', '/api/bills/:n/tips', (id, { db, body, now }) => { stopIfMoved(db); return ok(credit.addTip(db, id, body, now), 201); }],
  ['GET', '/api/tips', ({ db, query, now }) => ok(credit.tipReport(db, query.date, now))],

  ['GET', '/api/customers', ({ db, query }) => ok(guests.customers(db, query.search))],
  ['GET', '/api/customers/by-phone', ({ db, query }) => ok(guests.customerByPhone(db, query.phone))],
  ['POST', '/api/customers', ({ db, body, now }) => ok(guests.addCustomer(db, body, now), 201)],
  ['GET', '/api/customers/settings', ({ db }) => ok(guests.loyalty(db))],
  ['PUT', '/api/customers/settings', ({ db, body }) => ok(guests.saveLoyalty(db, body))],
  ['PUT', '/api/customers/:n', (id, { db, body }) => ok(guests.saveCustomer(db, id, body))],
  ['DELETE', '/api/customers/:n', (id, { db }) => { guests.forget(db, id); return none; }],
  ['GET', '/api/customers/:n/moves', (id, { db }) => ok(guests.moves(db, id))],
  ['GET', '/api/customers/:n/history', (id, { db, now }) => ok(guests.history(db, id, now))],
  ['GET', '/api/customers/:n/reorder', (id, { db, query }) => ok(guests.reorder(db, id, query.orderId))],
  ['POST', '/api/admin/menu/scan', ({ db, body }) => ok(scanned(db, body))],
  ['POST', '/api/admin/menu/import', ({ db, body }) => ok(importMenu(db, body))],

  ['GET', '/api/stock', ({ db }) => ok(stock.stockList(db))],
  ['POST', '/api/stock', ({ db, body, now }) => ok(stock.addStock(db, body, now), 201)],
  ['GET', '/api/stock/report', ({ db, query, now }) => ok(stock.stockReport(db, query, now))],
  ['GET', '/api/stock/expiry', ({ db, query, now }) => ok(stock.expiry(db, query, now))],
  ['POST', '/api/stock/batches/:n/waste', (id, { db, now }) => ok(stock.wasteBatch(db, id, now))],
  ['PUT', '/api/stock/:n', (id, { db, body }) => ok(stock.changeStock(db, id, body))],
  ['DELETE', '/api/stock/:n', (id, { db }) => { stock.removeStock(db, id); return none; }],
  ['GET', '/api/stock/:n/moves', (id, { db, query }) => ok(stock.movesOf(db, id, query))],
  ['POST', '/api/stock/:n/moves', (id, { db, body, now }) => ok(stock.moveStock(db, id, body, now))],
  ['GET', '/api/menu/:n/recipe', (id, { db }) => ok(stock.recipe(db, id))],
  ['PUT', '/api/menu/:n/recipe', (id, { db, body }) => ok(stock.saveRecipe(db, id, body))],
  ['GET', '/api/menu/:n/stock-link', (id, { db }) => ok(stock.stockLink(db, id))],
  ['PUT', '/api/menu/:n/stock-link', (id, { db, body }) => ok(stock.saveStockLink(db, id, body))],

  ['GET', '/api/offers/coupons', ({ db }) => ok(offers.coupons(db))],
  ['POST', '/api/offers/coupons', ({ db, body }) => ok(offers.saveCoupon(db, body), 201)],
  ['PUT', '/api/offers/coupons/:n', (id, { db, body }) => ok(offers.saveCoupon(db, body, id))],
  ['GET', '/api/offers/coupon-check', ({ db, query, now }) => ok(offers.checkCoupon(db, query, now))],
  ['GET', '/api/offers/groups', ({ db }) => ok(offers.guestGroups(db))],
  ['POST', '/api/offers/groups', ({ db, body }) => ok(offers.saveGuestGroup(db, body), 201)],
  ['PUT', '/api/offers/groups/:n', (id, { db, body }) => ok(offers.saveGuestGroup(db, body, id))],
  ['DELETE', '/api/offers/groups/:n', (id, { db }) => { offers.removeGuestGroup(db, id); return none; }],
  ['PUT', '/api/offers/guests/:n/group', (id, { db, body }) => ok(offers.putInGroup(db, id, body))],
  ['GET', '/api/offers/guest-group', ({ db, query }) => ok(offers.groupOfPhone(db, query.phone))],

  ['GET', '/api/dues/settings', ({ db }) => ok(khata.dueSettings(db))],
  ['PUT', '/api/dues/settings', ({ db, body }) => ok(khata.saveDueSettings(db, body))],
  ['GET', '/api/dues', ({ db }) => ok(khata.dues(db))],
  ['GET', '/api/dues/:n', (id, { db }) => ok(khata.duesOfGuest(db, id))],
  ['POST', '/api/bills/:n/due', (id, { db, body, now }) => { stopIfMoved(db); return ok(khata.putOnDue(db, id, body, now)); }],

  ['GET', '/api/shifts/current', ({ db }) => ok(till.currentShift(db))],
  ['GET', '/api/shifts', ({ db, query, now }) => ok(till.shiftsOf(db, query.date, now))],
  ['POST', '/api/shifts/open', ({ db, body, now }) => { stopIfMoved(db); return ok(till.openShift(db, body, now)); }],
  ['POST', '/api/shifts/current/movements', ({ db, body, now }) => { stopIfMoved(db); return ok(till.addMovement(db, body, now)); }],
  ['POST', '/api/shifts/current/close', ({ db, body, now }) => { stopIfMoved(db); return ok(till.closeShift(db, body, now)); }],
  ['GET', '/api/expenses', ({ db, query, now }) => ok(till.expensesOf(db, query.date, now))],
  ['POST', '/api/expenses', ({ db, body, now }) => { stopIfMoved(db); return ok(till.addExpense(db, body, now), 201); }],
  ['POST', '/api/expenses/:n/correct', (id, { db, body, now }) => { stopIfMoved(db); return ok(till.correctExpense(db, id, body, now)); }],
  ['GET', '/api/reports/day', ({ db, query, now }) => ok(dayReport(db, query.date, now))],
  ['GET', '/api/reports/sales', ({ db, query, now }) => ok(reports.salesReport(db, query, now))],
  ['GET', '/api/reports/gst', ({ db, query, now }) => ok(reports.gstReport(db, query, now))],
  ['GET', '/api/reports/guests', ({ db, query, now }) => ok(reports.guestReport(db, query, now))],
  ['GET', '/api/reports/analysis', ({ db, query, now }) => ok(analysis(db, query, now))],
  // Files: { file, type, text }.
  ['GET', '/api/reports/sales.csv', ({ db, query, now }) => ok(reports.salesCsv(db, query, now))],
  ['GET', '/api/reports/gst.csv', ({ db, query, now }) => ok(reports.gstCsv(db, query, now))],
  ['GET', '/api/reports/tally.xml', ({ db, query, now }) => ok(reports.tallyXml(db, query, now))],
  ['GET', '/api/reports/gstr1.csv', ({ db, query }) => ok(reports.gstr1Csv(db, query))],
  ['GET', '/api/reports/gstr1.json', ({ db, query }) => ok(reports.gstr1Json(db, query))],
  ...GROCERY,
].map(([method, address, answer]) => ({ method, address, pattern: new RegExp(`^${address.replace('.', '\\.').replaceAll(':n', '(\\d{1,15})').replace(':code', '([^/]+)')}$`), answer }));

// While the app is locked only these answer.
const OPEN_WHEN_LOCKED = /^\/api\/(phone(\/(setup|unlock|pin|finger))?|auth\/logout)$/;

export function memorySession() {
  let open = false;
  return { confirmed: false, get: () => open, set: (value) => { open = value; } };
}

const notReady = () => { throw new Refusal(503, null); };

export function createEngine(db, { clock = () => new Date(), report = () => {}, session = memorySession(), qr = notReady } = {}) {
  prepare(db);
  db.tx(() => finishImport(db, clock()));
  return {
    // OFFA9, for install.js: is it time to ask our server, what to send, and the answer. Not an address, so no page can call it.
    licence: {
      due: () => paid.licenceDue(db, clock()),
      ask: () => paid.licenceAsk(db),
      play: () => paid.licence(db, clock()).play,
      heard: (answer) => { startLog(db, clock()); db.tx(() => paid.licenceHeard(db, answer, clock())); return paid.licence(db, clock()); },
    },
    // OFFA20f, for install.js: the support details from our server, the feedback that has to go there, and the answers.
    support: {
      needed: () => read(db, 'support') === null,
      heard: (said) => db.tx(() => support.supportHeard(db, said)),
      ask: (version) => support.feedbackAsk(db, version),
      answered: (lines) => db.tx(() => support.feedbackHeard(db, lines, clock())),
      isSent: (id) => support.isSent(db, id),
    },
    // OFFA20c, for install.js: the bills that guests may open, and their stars.
    guests: {
      bills: () => (isMoved(db) ? null : guestLinks.billsToSend(db, clock())),
      sent: (bill) => db.tx(() => guestLinks.billSent(db, bill)),
      ask: () => guestLinks.ratingsAsk(db, clock()),
      heard: (list) => db.tx(() => guestLinks.ratingsHeard(db, list, clock())),
    },
    // What comes due by itself: advance orders become orders. Gives [{ token, name, due }]. Called once a minute (install.js).
    tick() {
      try {
        staff.setUser(db, undefined);
        startLog(db, clock());
        paid.rememberTime(db, clock());
        return people.isSetUp(db) && !isMoved(db) ? db.tx(() => advance.releaseDue(db, clock())) : [];
      } catch (error) {
        report(error);
        return [];
      }
    },
    handle({ method = 'GET', url, body }) {
      const [path, search = ''] = url.split('?');
      const query = Object.fromEntries(new URLSearchParams(search));
      const route = ROUTES.find((r) => r.method === method.toUpperCase() && r.pattern.test(path));
      if (!route) return { status: 404, body: null };
      const ids = route.pattern.exec(path).slice(1).map((v) => (route.address.endsWith(':code') ? decodeURIComponent(v) : Number(v)));
      try {
        if (!OPEN_WHEN_LOCKED.test(path) && people.isLocked(db, session)) return { status: 401, body: null };
        // setup, unlock and the PIN decide for themselves; all else as on the server (rights.json).
        staff.setUser(db, people.isLocked(db, session) ? undefined : staff.personOf(db, session) ?? undefined);
        if (!OPEN_WHEN_LOCKED.test(path) && !staff.may(staff.user(db).role, `${route.method} ${route.address}`)) return { status: 403, body: null };
        const now = clock();
        startLog(db, now);
        return db.tx(() => route.answer(...ids, { db, query, body: body ?? {}, now, session, qr }));
      } catch (error) {
        if (error instanceof Refusal) {
          error.keep?.();
          return { status: error.status, body: error.body };
        }
        report(error);
        return { status: 500, body: { message: 'Something went wrong on this phone. Nothing was saved, please try again.' } };
      }
    },
  };
}
