// OFFA16a: the settings page (order types, charges, limits). Checks and messages of Modules/Platform/StoreRules.cs. On a phone the owner decides
// alone, so "Dine-in orders" is also the switch for tables: with it the shop works with tables and running orders, without it as a quick counter.
import { checkFields } from './refuse.js';
import { read, save } from './store.js';
import { paise, rupees } from './money.js';
import { counterSettings } from './shop.js';
import { kitchenOn } from './kitchen.js';

const TYPES = ['DineIn', 'Takeaway', 'Delivery'];
// Kept by the phone itself: never changed from the page.
const FIXED = ['timeZone', 'kitchenScreenEnabled', 'simpleCounter', 'allowSupportAccess'];
const NAMES = {
  'tea-stall': 'Tea and coffee stall', 'takeaway-counter': 'Takeaway counter', 'food-truck': 'Food truck', 'juice-bar': 'Juice bar', 'ice-cream-parlour': 'Ice-cream parlour', 'pan-shop': 'Pan shop', cafe: 'Cafe', restaurant: 'Restaurant',
};

export const settings = (db) => ({ ...counterSettings(db), kitchenScreenEnabled: kitchenOn(db) });
export function outletType(db) {
  const type = read(db, 'set-up')?.type;
  return NAMES[type] ? { outletType: type, name: NAMES[type] } : { outletType: 'custom', name: 'Custom' };
}

function quickAmounts(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) return { values: null };
  if (!Array.isArray(value)) return { error: 'Enter whole numbers between 1 and 100000 (for example: 250, 500, 1000).' };
  if (!value.every(Number.isInteger)) return { error: 'Enter whole numbers between 1 and 100000 (no decimals or text).' };
  if (value.some((n) => n < 1 || n > 100000)) return { error: 'Each amount must be a whole number from 1 to 100000.' };
  if (value.length > 8) return { error: 'At most 8 quick amounts are allowed.' };
  if (new Set(value).size !== value.length) return { error: 'Quick amounts must not contain duplicates.' };
  return { values: value.length ? [...value].sort((a, b) => a - b) : null };
}

export function saveSettings(db, body) {
  const now = counterSettings(db);
  // Left out = keep what is saved.
  const next = Object.fromEntries(Object.keys(now).map((key) => [key, FIXED.includes(key) || body[key] === undefined ? now[key] : body[key]]));
  const errors = {};
  const between = (key, least, most, message, whole = true) => { if (!(next[key] >= least && next[key] <= most) || (whole && !Number.isInteger(next[key]))) errors[key.toLowerCase()] = [message]; };
  const oneOf = (key, values, message) => { if (!values.includes(next[key])) errors[key.toLowerCase()] = [message]; };
  between('businessDayStartHour', 0, 23, 'The business day starts at an hour from 0 to 23.');
  if (!next.dineInEnabled && !next.takeawayEnabled) errors.ordertypes = ['Turn on at least one order type.'];
  else if (!TYPES.includes(next.defaultOrderType) || !{ DineIn: next.dineInEnabled, Takeaway: next.takeawayEnabled, Delivery: next.deliveryEnabled }[next.defaultOrderType]) errors.defaultordertype = ['The default order type must be turned on.'];
  between('maxItemQuantity', 1, 999, 'The quantity limit must be from 1 to 999.');
  between('packingCharge', 0, 500, 'The packing charge must be from 0 to 500.', false);
  between('deliveryCharge', 0, 1000, 'The delivery charge must be from 0 to 1000.', false);
  between('openItemMaxPrice', 1, 100000, 'The open item limit must be from 1 to 100000.', false);
  between('firstToken', 1, 9999, 'The first token must be from 1 to 9999.');
  oneOf('askGuests', ['off', 'optional', 'required'], 'Asking for guests must be off, optional or required.');
  oneOf('menuTextSize', ['small', 'normal', 'large'], 'Choose small, normal or large.');
  oneOf('tokenSound', ['off', 'chime', 'voice'], 'Choose off, chime or voice.');
  oneOf('tokenVoiceLanguage', ['en', 'hi', 'gu'], 'Choose en, hi or gu.');
  between('readyTokenMinutes', 1, 240, 'Show ready tokens for 1 to 240 minutes.');
  between('lateAfterMinutes', 1, 120, 'Late after 1 to 120 minutes.');
  oneOf('touchSize', ['normal', 'large'], 'Choose normal or large.');
  ['quickAmountsKg', 'quickAmountsLitre'].forEach((key) => {
    const { values, error } = quickAmounts(next[key]);
    if (error) errors[key.toLowerCase()] = [error];
    next[key] = values;
  });
  checkFields(errors);
  ['packingCharge', 'deliveryCharge', 'openItemMaxPrice'].forEach((key) => { next[key] = rupees(paise(next[key])); });
  FIXED.forEach((key) => delete next[key]);
  save(db, 'outlet', next);
  return settings(db);
}
