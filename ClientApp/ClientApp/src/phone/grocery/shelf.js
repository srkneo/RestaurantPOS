// OFFA19a: the products of a grocery shop, the settings of its counter, discounts, offers and price rules: the rules and messages of Modules/Retail
// (RetailProducts, RetailRules, RetailScale, RetailSettings, RetailStore, RetailOffers, RetailPriceRules). Money is in paise, a quantity in
// thousandths (0.250 kg = 250), a percent in hundredths (7.5% = 750).
import { bad, conflict, missing, Refusal, text } from '../refuse.js';
import { change, insert, one, read, save } from '../store.js';
import { divide, paise, rupees } from '../money.js';
import { billing, businessDate, isDate, store } from '../shop.js';
import { isManager } from '../staff.js';

const UNITS = ['piece', 'kg', 'litre', 'pack'];
const GST = [0, 0.25, 1.5, 3, 5, 12, 18, 28, 40];
const PAGE = 50;
export const isLoose = (unit) => unit === 'kg' || unit === 'litre';
export const hundredths = (value) => Math.round(Number(value) * 100);
export const thousandths = (value) => Math.round(Number(value) * 1000);
// 12.345 is 12.34 and 12.355 is 12.36, as .NET rounds.
const halfEven = (value) => { const n = Number(value) * 100; const down = Math.floor(n); return Math.abs(n - down - 0.5) < 1e-6 ? down + (down % 2) : Math.round(n); };
export const decimals = (value, most) => { const n = Number(value) * 10 ** most; return Math.abs(n - Math.round(n)) < 1e-6; };
export const money = (p) => rupees(p).toFixed(2);
const notFound = (message) => { throw new Refusal(404, message ? { message } : null); };

export const codeOf = (value) => String(value ?? '').trim().toUpperCase();
const EAN = /^\d{13}$/;
const checkDigit = (code) => (10 - ([...code.slice(0, 12)].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10;
export const isEan = (code) => EAN.test(code) && checkDigit(code) === Number(code[12]);
const SHORT = /^[A-Za-z0-9-]*$/;

function checkCode(code) {
  if (code.length < 3 || code.length > 32 || !SHORT.test(code)) bad(`Barcode ${code} must be 3 to 32 letters, digits or dashes.`);
  if (EAN.test(code) && !isEan(code)) bad(`Barcode ${code} is not a valid EAN-13 code. Check the last digit.`);
}

export function checkProduct({ name, localName, shortCode, hsn, gstRate, mrp, sellingPrice, costPrice, unit, codes }) {
  if (!name) bad('Enter the product name.');
  if (name.length > 200) bad('The product name can be at most 200 characters.');
  if (localName?.length > 200) bad('The local name can be at most 200 characters.');
  if (shortCode && (shortCode.length > 20 || !SHORT.test(shortCode))) bad('The short code can be at most 20 letters, digits or dashes.');
  if (hsn && !/^(\d{4}|\d{6}|\d{8})$/.test(hsn)) bad('The HSN code must be 4, 6 or 8 digits.');
  if (!GST.includes(gstRate)) bad('Choose a GST rate: 0, 0.25, 1.5, 3, 5, 12, 18, 28 or 40%.');
  if (!(mrp > 0)) bad('Enter the MRP (more than 0).');
  if (mrp > 1000000) bad('The MRP can be at most ₹10,00,000.');
  if (!(sellingPrice > 0)) bad('Enter the selling price (more than 0).');
  if (sellingPrice > mrp) bad('The selling price cannot be more than the MRP.');
  if (costPrice != null && costPrice < 0) bad('The cost price cannot be below 0.');
  if (!UNITS.includes(unit)) bad('Choose a unit: piece, kg, litre or pack.');
  if (codes.length > 10) bad('A product can have at most 10 barcodes.');
  codes.forEach(checkCode);
  if (new Set(codes).size !== codes.length) bad('The same barcode is in the list twice.');
}

// Price rules: the owner lowers the price of a product, a category or a brand, for some days or always.
const same = (a, b) => a != null && b != null && a.trim().toLowerCase() === b.trim().toLowerCase();
const stateOf = (rule, today) => (!rule.active ? 'off' : rule.starts && rule.starts > today ? 'later' : rule.ends && rule.ends < today ? 'ended' : 'on');
const matches = (rule, p) => ({ product: () => rule.product_id === p.id, category: () => same(rule.category, p.category), brand: () => same(rule.brand, p.brand) })[rule.scope]?.() ?? false;
const priceOf = (rule, p) => Math.min(rule.kind === 'fixed' && rule.price !== null ? rule.price : divide(p.mrp * (10000 - (rule.percent ?? 0)), 10000), p.mrp);
const rulesToday = (db, now) => { const today = businessDate(db, now); return db.all('SELECT * FROM g_rule WHERE active = 1 ORDER BY id').filter((r) => stateOf(r, today) === 'on'); };
function best(rules, p) {
  return rules.filter((r) => matches(r, p)).map((r) => ({ price: priceOf(r, p), name: r.name })).filter((r) => r.price > 0 && r.price < p.price)
    .reduce((low, r) => (low === null || r.price < low.price ? r : low), null);
}
export const pricesFor = (db, now) => { const rules = rulesToday(db, now); return (p) => (rules.length ? best(rules, p) : null); };

const codesOf = (db, id) => db.all('SELECT code FROM g_code WHERE product_id = ? ORDER BY id', [id]).map((c) => c.code);
export function productDto(db, p, rule = null) {
  return {
    id: p.id, name: p.name, localName: p.local_name, shortCode: p.short_code, hsn: p.hsn, gstRate: p.rate / 100, mrp: rupees(p.mrp), sellingPrice: rupees(p.price),
    costPrice: isManager(db) && p.cost !== null ? rupees(p.cost) : null, unit: p.unit, isActive: Boolean(p.active), barcodes: codesOf(db, p.id), saving: rupees(p.mrp - p.price),
    plu: p.plu, category: p.category, brand: p.brand, todayPrice: rule && rupees(rule.price), priceRule: rule && rule.name,
  };
}
export const productOf = (db, id) => one(db, 'SELECT * FROM g_product WHERE id = ?', [id]) ?? missing();
const priced = (db, p, now) => productDto(db, p, p.active ? pricesFor(db, now)(p) : null);

const pluOf = (code) => (/^\d{1,5}$/.test(code) && Number(code) > 0 ? Number(code) : null);
export function byCode(db, raw) {
  const code = codeOf(raw);
  if (!code) return null;
  return one(db, 'SELECT p.* FROM g_product p JOIN g_code c ON c.product_id = p.id WHERE p.active = 1 AND c.code = ?', [code])
    ?? one(db, 'SELECT * FROM g_product WHERE active = 1 AND short_code = ?', [code])
    ?? (pluOf(code) ? one(db, 'SELECT * FROM g_product WHERE active = 1 AND plu = ?', [pluOf(code)]) : null);
}

const like = (words) => `%${words.replace(/[\\%_]/g, '\\$&')}%`;
export const FIND = `(p.name LIKE ? ESCAPE '\\' OR instr(p.local_name, ?) > 0 OR p.short_code = ? OR EXISTS (SELECT 1 FROM g_code c WHERE c.product_id = p.id AND c.code = ?))`;
export const findWith = (words) => [like(words), words, codeOf(words), codeOf(words)];
export function products(db, { q, all, page }, now) {
  const words = String(q ?? '').trim();
  const where = [all === 'true' && isManager(db) ? '1' : 'p.active = 1', ...(words ? [`(${FIND} OR p.brand LIKE ? ESCAPE '\\' OR p.plu = ?)`] : [])];
  const from = Math.max(0, (Number(page) || 1) - 1) * PAGE;
  const rows = db.all(`SELECT p.* FROM g_product p WHERE ${where.join(' AND ')} ORDER BY p.name COLLATE NOCASE, p.id LIMIT ${PAGE} OFFSET ${from}`, words ? [...findWith(words), like(words), pluOf(codeOf(words)) ?? -1] : []);
  const rule = pricesFor(db, now);
  return rows.map((p) => productDto(db, p, p.active ? rule(p) : null));
}
export const product = (db, id, now) => priced(db, productOf(db, id), now);
export const scanned = (db, code, now) => priced(db, byCode(db, code) ?? notFound('No product has this barcode or short code.'), now);

export function saveProduct(db, body, id = null) {
  const now = id === null ? null : productOf(db, id);
  const codes = (Array.isArray(body.barcodes) ? body.barcodes : []).map(codeOf).filter(Boolean);
  const clean = {
    name: String(body.name ?? '').trim(), localName: text(body.localName), shortCode: text(body.shortCode) && codeOf(body.shortCode), hsn: text(body.hsn),
    gstRate: Number(body.gstRate ?? 0), mrp: Number(body.mrp ?? 0), sellingPrice: Number(body.sellingPrice ?? 0), costPrice: body.costPrice ?? null, unit: text(body.unit)?.toLowerCase() ?? 'piece', codes,
  };
  checkProduct(clean);
  const plu = body.plu ?? null;
  if (plu !== null && !(Number.isInteger(plu) && plu >= 1 && plu <= 99999)) bad('The PLU must be a number from 1 to 99999.');
  const [category, brand] = [text(body.category), text(body.brand)];
  if (category?.length > 60) bad('The category can have at most 60 characters.');
  if (brand?.length > 100) bad('The brand can have at most 100 characters.');
  const other = (sql, value) => one(db, `SELECT p.name FROM g_product p ${sql} AND p.id <> ?`, [value, id ?? 0])?.name;
  if (clean.shortCode && other('WHERE p.short_code = ?', clean.shortCode)) conflict(`Short code ${clean.shortCode} is already used by another product.`);
  const holder = plu !== null && other('WHERE p.plu = ?', plu);
  if (holder) conflict(`PLU ${plu} is already used by ${holder}.`);
  codes.forEach((code) => { const name = other('JOIN g_code c ON c.product_id = p.id WHERE c.code = ?', code); if (name) conflict(`Barcode ${code} is already on ${name}.`); });
  const row = {
    name: clean.name, local_name: clean.localName, short_code: clean.shortCode, plu, category, brand, hsn: clean.hsn, rate: hundredths(clean.gstRate), mrp: paise(clean.mrp),
    price: paise(clean.sellingPrice), cost: clean.costPrice === null ? null : paise(clean.costPrice), unit: clean.unit, active: body.isActive === false ? 0 : 1,
  };
  const saved = id ?? insert(db, 'g_product', row);
  if (now) change(db, 'g_product', id, row);
  const had = codesOf(db, saved);
  had.filter((c) => !codes.includes(c)).forEach((c) => db.run('DELETE FROM g_code WHERE product_id = ? AND code = ?', [saved, c]));
  codes.filter((c) => !had.includes(c)).forEach((c) => insert(db, 'g_code', { product_id: saved, code: c }));
  return { ...productDto(db, productOf(db, saved)) };
}

// The settings of the counter, and the labels of a weighing scale: 21 PPPPP VVVVV C, with the PLU and the grams (or the price in paise).
const SETTINGS = { shiftsRequired: false, voidPinRequired: false, scaleLabels: false, scalePrefix: '21', scaleValue: 'weight' };
export const settings = (db) => ({ ...SETTINGS, ...read(db, 'grocery') });
export function saveSettings(db, body) {
  const [prefix, value] = [body.scalePrefix?.trim(), body.scaleValue?.trim().toLowerCase()];
  if (prefix != null && !/^2\d$/.test(prefix)) bad('Scale labels must start with two digits from 20 to 29.');
  if (value != null && !['weight', 'price'].includes(value)) bad('Choose what the scale prints after the PLU: weight or price.');
  const next = { shiftsRequired: body.shiftsRequired, voidPinRequired: body.voidPinRequired, scaleLabels: body.scaleLabels, scalePrefix: prefix, scaleValue: value };
  save(db, 'grocery', { ...settings(db), ...Object.fromEntries(Object.entries(next).filter(([, v]) => v != null)) });
  return settings(db);
}
export function scaleLabel(db, raw, now) {
  const { scaleLabels, scalePrefix, scaleValue } = settings(db);
  if (!scaleLabels) notFound('Scale labels are switched off. The owner can switch them on under Grocery products.');
  const code = codeOf(raw);
  if (!EAN.test(code) || !code.startsWith(scalePrefix)) bad(`This is not a scale label for this shop. Scale labels have 13 digits and start with ${scalePrefix}.`);
  if (!isEan(code)) bad("This scale label's barcode is damaged. Check the last digit, or type the PLU and the weight.");
  const [plu, value] = [Number(code.slice(2, 7)), Number(code.slice(7, 12))];
  if (plu === 0) bad('This scale label has no PLU.');
  const p = one(db, 'SELECT * FROM g_product WHERE active = 1 AND plu = ?', [plu]) ?? notFound(`No product has PLU ${plu}. Add the PLU to the product under Grocery products.`);
  if (p.unit !== 'kg') bad(`${p.name} is sold by ${p.unit}, not by kg, so it can't come from a scale label.`);
  if (value === 0) bad('This scale label shows no weight or price.');
  const rule = pricesFor(db, now)(p);
  if (scaleValue === 'weight') return { product: productDto(db, p, rule), quantity: value / 1000, labelAmount: null };
  const grams = divide(value * 1000, rule?.price ?? p.price);
  if (grams <= 0) bad(`The price on this label is too small for ${p.name}.`);
  return { product: productDto(db, p, rule), quantity: grams / 1000, labelAmount: rupees(value) };
}

// The top of a grocery bill, and the UPI code of the customer screen.
export function shopDetails(db) {
  const s = store(db);
  return { shopName: s.restaurantName, outletName: s.outletName, address: s.address, phone: s.phone, gstin: s.gstin, header: s.receiptHeader, footer: s.receiptFooter, upiReady: Boolean(billing(db).upiId) };
}
export function upiCode(db, { amount }) {
  const rs = Number(amount);
  if (!(rs > 0 && rs <= 1000000)) bad('Send the amount to pay by UPI (more than ₹0, at most ₹10,00,000).');
  if (!decimals(rs, 2)) bad('Use at most 2 decimals in the amount.');
  const { upiId, upiName } = billing(db);
  if (!upiId) notFound('Add your UPI ID under Billing settings first.');
  const shop = store(db).restaurantName;
  return `upi://pay?pa=${upiId.trim()}&pn=${encodeURIComponent(upiName || shop)}&am=${rs.toFixed(2)}&cu=INR&tn=${encodeURIComponent(shop.slice(0, 50))}`;
}

const discountDto = (d) => ({ id: d.id, name: d.name, percent: d.percent / 100, maxAmount: d.most === null ? null : rupees(d.most), isActive: Boolean(d.active) });
export const discounts = (db, { all }) => db.all(`SELECT * FROM g_discount ${all === 'true' && isManager(db) ? '' : 'WHERE active = 1'} ORDER BY percent, name COLLATE NOCASE`).map(discountDto);
export function saveDiscount(db, body, id = null) {
  if (id !== null && !one(db, 'SELECT id FROM g_discount WHERE id = ?', [id])) missing();
  const name = String(body.name ?? '').trim();
  if (!name || name.length > 60) bad('Enter a discount name of at most 60 characters.');
  if (!(body.percent > 0 && body.percent <= 90)) bad('The discount must be more than 0% and at most 90%.');
  if (body.maxAmount != null && !(body.maxAmount > 0)) bad('The largest discount must be more than ₹0, or empty for no limit.');
  const row = { name, percent: halfEven(body.percent), most: body.maxAmount == null ? null : paise(body.maxAmount), active: body.isActive === false ? 0 : 1 };
  const saved = id ?? insert(db, 'g_discount', row);
  if (id !== null) change(db, 'g_discount', id, row);
  return discountDto(one(db, 'SELECT * FROM g_discount WHERE id = ?', [saved]));
}

// Offers: buy 2 get 1 free, or 3 for ₹100. At most one on a product at a time.
export function savingOf(offer, price, quantity) {
  if (!offer || quantity <= 0 || price <= 0) return 0;
  const pieces = Math.floor(quantity / 1000);
  if (offer.kind === 'buyget') return price * Math.floor(pieces / (offer.buy + offer.free)) * offer.free;
  const each = price * offer.buy - offer.price;
  return each > 0 ? Math.floor(pieces / offer.buy) * each : 0;
}
export function offersOn(db) {
  const on = new Map();
  db.all('SELECT * FROM g_offer WHERE active = 1 ORDER BY id').forEach((o) => { if (!on.has(o.product_id)) on.set(o.product_id, o); });
  return on;
}
const offerDto = (o) => ({ id: o.id, name: o.name, kind: o.kind, productId: o.product_id, productName: o.product, unit: o.unit, sellingPrice: rupees(o.now), buy: o.buy, free: o.free, price: o.price === null ? null : rupees(o.price), isActive: Boolean(o.active) });
const OFFERS = 'SELECT o.*, p.name AS product, p.unit, p.price AS now FROM g_offer o JOIN g_product p ON p.id = o.product_id';
export const offers = (db, { all }) => db.all(`${OFFERS} ${all === 'true' && isManager(db) ? '' : 'WHERE o.active = 1'} ORDER BY o.active DESC, p.name COLLATE NOCASE, o.id`).map(offerDto);
export function saveOffer(db, body, id = null) {
  if (id !== null && !one(db, 'SELECT id FROM g_offer WHERE id = ?', [id])) missing();
  const name = String(body.name ?? '').trim();
  const p = one(db, 'SELECT * FROM g_product WHERE id = ?', [body.productId ?? 0]);
  const on = body.isActive !== false;
  const [buy, free] = [body.buy ?? 0, body.free];
  const pieces = (n, least) => Number.isInteger(n) && n >= least && n <= 99;
  if (!name || name.length > 60) bad('Enter an offer name of at most 60 characters.');
  if (!['buyget', 'multi'].includes(body.kind)) bad('Choose the kind of offer: buy and get free, or a price for many.');
  if (!p) bad('Choose a product that is on sale.');
  if (isLoose(p.unit)) bad('Offers work only for products sold by the piece or pack.');
  if (on && !p.active) bad('Choose a product that is on sale.');
  if (body.kind === 'buyget') {
    if (!pieces(buy, 1) || !pieces(free, 1)) bad('Buy and free must each be 1 to 99 pieces.');
  } else {
    if (!pieces(buy, 2)) bad('A price for many needs 2 to 99 pieces.');
    if (!(body.price > 0)) bad('Enter the offer price (more than ₹0).');
    if (!decimals(body.price, 2)) bad('The offer price can have at most 2 decimals.');
    if (on && paise(body.price) >= p.price * buy) bad(`The price for ${buy} must be below ₹${money(p.price * buy)}, what ${buy} cost now.`);
  }
  if (on && one(db, 'SELECT id FROM g_offer WHERE active = 1 AND product_id = ? AND id <> ?', [p.id, id ?? 0])) conflict(`${p.name} already has an offer on. Switch that one off first.`);
  const row = { name, kind: body.kind, product_id: p.id, buy, free: body.kind === 'buyget' ? free : 0, price: body.kind === 'multi' ? paise(body.price) : null, active: on ? 1 : 0 };
  const saved = id ?? insert(db, 'g_offer', row);
  if (id !== null) change(db, 'g_offer', id, row);
  return offerDto(one(db, `${OFFERS} WHERE o.id = ?`, [saved]));
}

const ORDER = ['on', 'later', 'ended', 'off'];
export function rules(db, { all }, now) {
  const today = businessDate(db, now);
  const shelf = db.all('SELECT id, name, category, brand, active FROM g_product');
  const names = new Map(shelf.map((p) => [p.id, p.name]));
  const byName = (a, b) => a.name.localeCompare(b.name, 'en') || a.id - b.id;
  return db.all(`SELECT * FROM g_rule ${all === 'true' ? '' : 'WHERE active = 1'}`).map((r) => ({
    id: r.id, name: r.name, scope: r.scope, productId: r.product_id, productName: names.get(r.product_id) ?? null, category: r.category, brand: r.brand, kind: r.kind, price: r.price === null ? null : rupees(r.price),
    percent: r.percent === null ? null : r.percent / 100, startsOn: r.starts, endsOn: r.ends, isActive: Boolean(r.active), state: stateOf(r, today), products: shelf.filter((p) => p.active && matches(r, p)).length,
  })).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || byName(a, b));
}
export function groups(db) {
  const distinct = (column) => {
    const seen = new Map();
    db.all(`SELECT ${column} AS v FROM g_product ORDER BY id`).forEach(({ v }) => { if (v?.trim() && !seen.has(v.trim().toLowerCase())) seen.set(v.trim().toLowerCase(), v.trim()); });
    return [...seen.values()].sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1));
  };
  return { categories: distinct('category'), brands: distinct('brand') };
}
export function saveRule(db, body, now, id = null) {
  if (id !== null && !one(db, 'SELECT id FROM g_rule WHERE id = ?', [id])) missing();
  const name = String(body.name ?? '').trim();
  const on = body.isActive !== false;
  const p = body.scope === 'product' && body.productId ? one(db, 'SELECT * FROM g_product WHERE id = ?', [body.productId]) : null;
  const [category, brand] = [text(body.category), text(body.brand)];
  if (!name || name.length > 60) bad('Enter a rule name of at most 60 characters.');
  if (body.scope === 'product') { if (!p || (on && !p.active)) bad('Choose a product that is on sale.'); }
  else if (body.scope === 'category') { if (!category || category.length > 60) bad('Enter the category, at most 60 characters.'); }
  else if (body.scope === 'brand') { if (!brand || brand.length > 100) bad('Enter the brand, at most 100 characters.'); }
  else bad('Choose what the rule is for: one product, a category or a brand.');
  if (body.kind === 'fixed') {
    if (!p) bad('A fixed price works for one product only. For a category or a brand, take a percent off the MRP.');
    if (!(body.price > 0)) bad('Enter the rule price (more than ₹0).');
    if (!decimals(body.price, 2)) bad('The rule price can have at most 2 decimals.');
    if (paise(body.price) > p.mrp) bad(`The rule price can't be more than the MRP of ₹${money(p.mrp)}.`);
    if (on && paise(body.price) >= p.price) bad(`The rule price must be below the selling price of ₹${money(p.price)}. Rules only lower prices.`);
  } else if (body.kind === 'percent') {
    if (!(body.percent > 0 && body.percent <= 90)) bad('Take more than 0% and at most 90% off the MRP.');
    if (!decimals(body.percent, 2)) bad('The percent can have at most 2 decimals.');
  } else bad('Choose the kind of rule: a fixed price, or a percent off the MRP.');
  const day = (value) => (value == null || value === '' ? null : isDate(value) ? value : bad('Use the date format yyyy-MM-dd.'));
  const [starts, ends] = [day(body.startsOn), day(body.endsOn)];
  if (starts && ends && ends < starts) bad("The last day can't be before the first day.");
  if (on && ends && ends < businessDate(db, now)) bad('The last day has already passed. Pick today or a later day, or switch the rule off.');
  const row = {
    name, scope: body.scope, product_id: p?.id ?? null, category: body.scope === 'category' ? category : null, brand: body.scope === 'brand' ? brand : null, kind: body.kind,
    price: body.kind === 'fixed' ? paise(body.price) : null, percent: body.kind === 'percent' ? hundredths(body.percent) : null, starts, ends, active: on ? 1 : 0,
  };
  const saved = id ?? insert(db, 'g_rule', row);
  if (id !== null) change(db, 'g_rule', id, row);
  return rules(db, { all: 'true' }, now).find((r) => r.id === saved);
}
