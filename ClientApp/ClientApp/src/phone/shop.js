// The shop's own details and settings on the phone, and its business day (India time; the day changes at 4 in the morning like on the server).
import { checkFields, text } from './refuse.js';
import { one, read, save } from './store.js';
import { paise } from './money.js';
import { hasLogo } from './pictures.js';

const STORE = { restaurantName: 'My shop', outletName: 'Main', address: null, phone: null, gstin: null, fssai: null, receiptFooter: null, receiptHeader: null };
const BILLING = { taxMode: 'None', pricesIncludeTax: true, billPrefix: 'INV', upiId: null, upiName: null, paperWidth: 58, printLanguage: 'en', smallChangeLimit: 5, specifiedPremises: false, logoOnBill: false, billQrOnBill: false, picturesOnBill: false };
const COUNTER = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway', takeawayNeedsName: false,
  maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: false, menuTextSize: 'normal', simpleCounter: true, allowSupportAccess: false, payFirst: false,
  tokenSound: 'voice', tokenVoiceLanguage: 'en', showPosPhotos: true, readyTokenMinutes: 15, touchSize: 'normal', lateAfterMinutes: 15,
  deliveryEnabled: false, packingCharge: 0, deliveryCharge: 0, openItemMaxPrice: 2000, askGuests: 'off', quickAmountsKg: null, quickAmountsLitre: null,
};

export const store = (db) => ({ ...STORE, ...read(db, 'store') });
export const billing = (db) => ({ ...BILLING, ...read(db, 'billing') });
// The till opens the bill at once after an order, unless the shop has tables; without tables it is a quick counter.
const PAY_FIRST = ['takeaway-counter', 'juice-bar', 'food-truck'];
export function counterSettings(db) {
  const saved = read(db, 'outlet');
  const all = { ...COUNTER, payFirst: PAY_FIRST.includes(read(db, 'set-up')?.type), ...saved };
  return { ...all, simpleCounter: !all.dineInEnabled };
}
export const owner = (db) => ({ name: 'Owner', ...read(db, 'owner') });

const HOUR = 3600000;
const inIndia = (now) => new Date(now.getTime() + 5.5 * HOUR);
export const indiaHour = (at) => inIndia(new Date(at)).getUTCHours();
export const indiaTime = (now) => inIndia(now).toISOString().slice(11, 16);
export const businessDate = (db, now) => new Date(inIndia(now).getTime() - counterSettings(db).businessDayStartHour * HOUR).toISOString().slice(0, 10);
export const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

const GSTIN = /^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const isGstin = (value) => GSTIN.test(value);

// The Google page for reviews; every bill then gets its QR code (Modules/Billing/ReviewLink.cs).
export const reviewLink = (db) => ({ reviewUrl: read(db, 'review') });
export function saveReviewLink(db, body) {
  const url = text(body.reviewUrl);
  if (url && (url.length > 300 || !/^https:\/\/[^\s/]+/i.test(url))) checkFields({ reviewurl: ['Paste the full https:// link of your Google review page.'] });
  save(db, 'review', url);
  return reviewLink(db);
}

export function saveStore(db, body) {
  const errors = {};
  const next = Object.fromEntries(Object.keys(STORE).map((key) => [key, text(body[key])]));
  const longest = { restaurantName: 100, outletName: 100, address: 300, phone: 20, receiptFooter: 200, receiptHeader: 200 };
  Object.entries(longest).forEach(([key, most]) => { if (next[key]?.length > most) errors[key.toLowerCase()] = [`Use at most ${most} characters.`]; });
  if (!next.restaurantName) errors.restaurantname = ['Enter the name of your business.'];
  next.outletName ??= STORE.outletName;
  next.gstin = next.gstin?.toUpperCase() ?? null;
  if (next.gstin && !isGstin(next.gstin)) errors.gstin = ['Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM.'];
  if (next.fssai && !/^\d{14}$/.test(next.fssai)) errors.fssai = ['The FSSAI number has 14 digits.'];
  checkFields(errors);
  save(db, 'store', next);
  return storeProfile(db);
}
export const storeProfile = (db) => ({ ...store(db), hasLogo: hasLogo(db) });

export function saveBilling(db, body) {
  const errors = {};
  const now = billing(db);
  const mode = ['Regular', 'Composition', 'None'].find((m) => m.toLowerCase() === String(body.taxMode ?? '').trim().toLowerCase());
  const prefix = String(body.billPrefix ?? '').trim().toUpperCase();
  if (!mode) errors.taxmode = ['Choose Regular, Composition or None.'];
  if (!/^[A-Z0-9]{1,3}$/.test(prefix)) errors.billprefix = ['Use 1 to 3 letters or digits, for example INV.'];
  if (text(body.upiId) && !/^[A-Za-z0-9._-]{2,200}@[A-Za-z][A-Za-z0-9]{1,63}$/.test(body.upiId.trim())) errors.upiid = ['Enter a UPI ID like yourname@okaxis.'];
  if (body.upiName?.length > 50) errors.upiname = ['The name for UPI can be at most 50 characters.'];
  if (![58, 80].includes(body.paperWidth)) errors.paperwidth = ['Choose 58 mm or 80 mm paper.'];
  if (!['en', 'gu', 'hi'].includes(body.printLanguage)) errors.printlanguage = ['Choose English (en), Gujarati (gu) or Hindi (hi).'];
  if (body.smallChangeLimit != null && !(body.smallChangeLimit >= 0 && body.smallChangeLimit <= 20)) errors.smallchangelimit = ['Small change can be from 0 (off) to 20 rupees.'];
  checkFields(errors);
  save(db, 'billing', {
    ...now, taxMode: mode, pricesIncludeTax: body.pricesIncludeTax !== false, billPrefix: prefix, upiId: text(body.upiId), upiName: text(body.upiName),
    paperWidth: body.paperWidth, printLanguage: body.printLanguage, picturesOnBill: body.picturesOnBill ?? now.picturesOnBill, billQrOnBill: body.billQrOnBill ?? now.billQrOnBill, logoOnBill: body.logoOnBill ?? now.logoOnBill,
    smallChangeLimit: Math.round(body.smallChangeLimit ?? now.smallChangeLimit),
  });
  return billing(db);
}

// A Bluetooth printer knows only English letters. A shop with Gujarati or Hindi on its bill gets the bill as a picture without having to know that.
function needsPictures(db, settings) {
  const plain = (words) => /^[\x20-\x7e]*$/.test(words ?? '');
  const shop = store(db);
  return settings.printLanguage !== 'en' || ![shop.restaurantName, shop.outletName, shop.address, shop.receiptHeader, shop.receiptFooter].every(plain)
    || Boolean(one(db, "SELECT id FROM item WHERE deleted = 0 AND name GLOB '*[^ -~]*' LIMIT 1"));
}

export function printSettings(db) {
  const b = billing(db);
  return {
    paperWidth: b.paperWidth, printLanguage: b.printLanguage, upiReady: Boolean(b.upiId), reviewReady: Boolean(reviewLink(db).reviewUrl), feedbackReady: read(db, 'guest-feedback') === true, reprintNeedsPin: read(db, 'reprint-pin') !== false,
    smallChangeLimit: b.smallChangeLimit, tokensReady: false, logoOnBill: b.logoOnBill && hasLogo(db), billQrOnBill: b.billQrOnBill, picturesOnBill: b.picturesOnBill || needsPictures(db, b),
  };
}
export const openItemMost = (db) => paise(counterSettings(db).openItemMaxPrice || 2000);
