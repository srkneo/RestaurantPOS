// OFFA19d: many products at once: the starter list, the product list of the software that the shop used before (Excel or CSV), and the price sheet. The
// rules and messages of Modules/Retail (RetailStarter, RetailProductImport, RetailPriceSheet).
import { bad, missing, Refusal, text } from '../refuse.js';
import { change, insert, one } from '../store.js';
import { paise, rupees } from '../money.js';
import { cell } from './ranges.js';
import { checkProduct, codeOf, hundredths, money } from './shelf.js';
import { addMove, checkQuantity } from './shelfStock.js';
import { parseCsv, readSheet } from './sheetFile.js';
import STARTER from './starterList.json';

const nameKey = (name) => name.trim().toLowerCase();
const namesOf = (db) => new Set(db.all('SELECT name FROM g_product').map((p) => nameKey(p.name)));
const inGroup = (key) => STARTER.items.filter(([group]) => group === key);

export function starterGroups(db) {
  const names = namesOf(db);
  return Object.entries(STARTER.groups).map(([key, name]) => { const items = inGroup(key); return { key, name, items: items.length, added: items.filter((i) => names.has(nameKey(i[1]))).length }; });
}
export function starterItems(key) {
  if (!STARTER.groups[key]) missing();
  return inGroup(key).map(([group, name, localName, brand, unit, hsn, gstRate, mrp]) => ({ group, name, localName, brand, unit, hsn, gstRate, mrp }));
}
// Off sale, until the owner has checked the prices.
export function addStarter(db, { groups }) {
  const keys = (Array.isArray(groups) ? groups : []).map((k) => String(k ?? '').trim()).filter(Boolean);
  if (!keys.length) bad('Pick at least one group of products.');
  const unknown = keys.find((k) => !STARTER.groups[k]);
  if (unknown) bad(`There is no group of starter products called ${unknown}.`);
  const names = namesOf(db);
  const all = [...new Set(keys)].flatMap(inGroup);
  const fresh = all.filter(([, name]) => !names.has(nameKey(name)));
  fresh.forEach(([group, name, localName, brand, unit, hsn, gst, mrp]) => insert(db, 'g_product', {
    name, local_name: localName, short_code: null, plu: null, category: STARTER.groups[group], brand, hsn, rate: hundredths(gst), mrp: paise(mrp), price: paise(mrp), cost: null, unit, active: 0,
  }));
  return { added: fresh.length, skipped: all.length - fresh.length };
}

// A money cell as Excel may save it: "₹1,450.00", " 28 " or "28.5". null: empty; undefined: not a number.
function moneyCell(value) {
  const words = value.replace(/₹|Rs\.|,/g, '').trim();
  if (!words) return null;
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(words) ? Number(words) : undefined;
}
const YES = { yes: true, y: true, true: true, 1: true, no: false, n: false, false: false, 0: false };
const yesNo = (value) => { const key = value.trim().toLowerCase(); return Object.hasOwn(YES, key) ? YES[key] : null; };
const wrongRows = (message, errors) => { throw new Refusal(400, { message, rows: errors.sort((a, b) => a.line - b.line).slice(0, 20).map((e) => `Row ${e.line}: ${e.message}`), more: Math.max(0, errors.length - 20) }); };
// The message with which check() says no, or null.
const said = (check) => { try { check(); return null; } catch (e) { if (e instanceof Refusal) return e.body.message; throw e; } };

// The product list of another software: headings are found by name, in any order.
const HEADINGS = [
  ['name', 'Name', 'productname itemname product item description itemdescription particulars nameofitem'], ['local', 'Local name', 'gujaratiname hindiname nameingujarati nameinhindi regionalname secondname'],
  ['barcode', 'Barcode', 'barcodes barcodeno ean eancode ean13 upc scancode'], ['code', 'Short code', 'itemcode productcode code sku alias itemno'],
  ['category', 'Category', 'group itemgroup department section productgroup categoryname'], ['brand', 'Brand', 'company manufacturer make mfg brandname'], ['unit', 'Unit', 'uom units unitofmeasure per'],
  ['hsn', 'HSN', 'hsncode hsnsac hsnsaccode hsnno'], ['gst', 'GST %', 'gst% gst gstrate tax tax% taxrate gstper igst igst% gstslab'], ['mrp', 'MRP', 'mrprate maximumretailprice mrp₹ mrp(₹) mrprs'],
  ['price', 'Selling price', 'saleprice salerate salesprice salesrate sellingrate rate price sp retailprice retailrate sellprice ourprice'],
  ['cost', 'Cost price', 'cost purchaseprice purchaserate costrate buyingprice cp landingcost pprice'],
  ['stock', 'Stock', 'qty quantity openingstock openingqty stockqty closingstock currentstock balance balanceqty onhand instock'], ['sale', 'On sale', 'active isactive onsaleyesno'],
];
const UNITS = Object.fromEntries(Object.entries({
  piece: 'piece pieces pc pcs nos no each ea unit units number bottle btl', pack: 'pack packs packet packets pkt pkts pac box bag pouch set dozen', kg: 'kg kgs kilo kilogram kilograms', litre: 'litre litres liter liters ltr ltrs lt l',
}).flatMap(([unit, words]) => words.split(' ').map((w) => [w, unit])));
const headingKey = (heading) => heading.trim().toLowerCase().replace(/[\s._\-/:*']/g, '');
const MOST = 5000;

function mapOf(header) {
  const keys = header.map(headingKey);
  const map = {};
  HEADINGS.forEach(([field, heading, others]) => {
    // The template's own word first, then the others in their order, so "Rate" is only the price when nothing better is there.
    const n = [headingKey(heading), ...others.split(' ')].map((w) => keys.indexOf(w)).find((i) => i >= 0 && !Object.values(map).includes(i));
    if (n !== undefined) map[field] = n;
  });
  return map;
}
// "18", "18%", "GST 18%" and Excel's percent cell 0.18 all mean 18. Empty means 0.
const RATES = [0, 0.25, 1.5, 3, 5, 12, 18, 28, 40];
function gstOf(value) {
  const words = value.replace(/[^0-9.]/g, '');
  if (!words) return !value || /\p{L}/u.test(value) ? 0 : null;
  const rate = /^(\d+\.?\d*|\.\d+)$/.test(words) ? Number(words) : NaN;
  return RATES.find((r) => r === rate) ?? RATES.find((r) => Math.abs(r - rate * 100) < 1e-9) ?? null;
}

function rowOf(value) {
  const name = value('name') || bad('Enter the product name.');
  const [mrpCell, priceCell, cost] = [['mrp', 'The MRP must be a number.'], ['price', 'The selling price must be a number.'], ['cost', 'The cost price must be a number, or empty.']].map(([field, no]) => {
    const n = moneyCell(value(field));
    return n === undefined ? bad(no) : n;
  });
  // Many lists have only one price: it is the MRP and the selling price. 0 counts as empty.
  const [mrp, price] = [mrpCell > 0 ? mrpCell : priceCell, priceCell > 0 ? priceCell : mrpCell];
  if (!(mrp > 0) || !(price > 0)) bad('Enter the MRP or the selling price (more than 0).');
  const gstRate = gstOf(value('gst')) ?? bad(`The GST rate ${value('gst')} is not known. Use 0, 5, 12, 18, 28 or 40.`);
  const unitCell = value('unit').toLowerCase().replace(/\.+$/, '');
  const unit = unitCell ? (Object.hasOwn(UNITS, unitCell) ? UNITS[unitCell] : bad(`The unit ${value('unit')} is not known. Use piece, pack, kg or litre.`)) : 'piece';
  // Excel drops the 0 in front of a code like 0402.
  const hsn = value('hsn').replace(/[\s.]/g, '').replace(/^(\d{3}|\d{5}|\d{7})$/, '0$1');
  const codes = [];
  value('barcode').split(/[ ;|,/\n]+/).map((c) => c.trim()).filter(Boolean).forEach((part) => {
    if (/E\+/i.test(part)) bad(`Excel has shortened the barcode to ${part}. Save the file as an Excel workbook (.xlsx) and import that instead of the CSV.`);
    if (!codes.includes(codeOf(part))) codes.push(codeOf(part));
  });
  const stockCell = moneyCell(value('stock'));
  if (stockCell === undefined) bad('The stock must be a number, or empty.');
  const onSale = value('sale') ? yesNo(value('sale')) ?? bad('On sale must be yes or no.') : true;
  const row = {
    name, localName: text(value('local')), shortCode: text(value('code')) && codeOf(value('code')), category: text(value('category')), brand: text(value('brand')), unit, hsn: text(hsn), gstRate,
    mrp: rupees(paise(mrp)), sellingPrice: rupees(paise(price)), costPrice: cost === null ? null : rupees(paise(cost)), codes, onSale, stock: null,
  };
  checkProduct(row);
  if (row.category?.length > 60) bad('The category can have at most 60 characters.');
  if (row.brand?.length > 100) bad('The brand can have at most 100 characters.');
  // Other software shows stock below 0 when goods were sold before they were entered: it starts at 0 here.
  if (stockCell > 0) { const no = said(() => { row.stock = checkQuantity(stockCell, unit, true); }); if (no) bad(`Stock: ${no}`); }
  return row;
}

export function importProducts(db, { save }, body, now) {
  const table = readSheet(body.file, MOST);
  // Other software often puts the shop's name and a date above the headings: the first row with a name and an MRP or price heading counts.
  const at = table.slice(0, 15).findIndex((r) => { const m = mapOf(r); return 'name' in m && ('mrp' in m || 'price' in m); });
  if (at < 0) bad('The file needs a row of headings with at least Name and MRP. Download the sample file to see them.');
  const map = mapOf(table[at]);
  const filled = table.slice(at + 1).filter((r) => r.some((c) => c.trim())).length;
  if (!filled) bad('There are no products under the headings.');
  if (filled > MOST) bad(`Import at most ${MOST} products at a time. Split the file and import it in parts.`);
  const [errors, rows, names, shorts, codes] = [[], [], new Map(), new Map(), new Map()];
  table.forEach((cells, i) => {
    if (i <= at || cells.every((c) => !c.trim())) return;
    const line = i + 1;
    let row = null;
    const twice = (what, where) => (where === undefined ? null : `${what} is in the file twice (also in row ${where}).`);
    const code = () => row.codes.find((c) => codes.has(c));
    const problem = said(() => { row = rowOf((field) => (cells[map[field]] ?? '').trim()); })
      ?? twice(row.name, names.get(nameKey(row.name))) ?? (row.shortCode && twice(`Short code ${row.shortCode}`, shorts.get(row.shortCode))) ?? twice(`Barcode ${code()}`, codes.get(code()));
    if (problem) { errors.push({ line, message: problem }); return; }
    names.set(nameKey(row.name), line);
    if (row.shortCode) shorts.set(row.shortCode, line);
    row.codes.forEach((c) => codes.set(c, line));
    rows.push(row);
  });
  if (errors.length) wrongRows('Nothing was added. Fix these rows and choose the file again.', errors);
  // A product that the shop already has (the same name, short code or barcode) is skipped, never changed.
  const known = namesOf(db);
  const fresh = rows.filter((r) => !known.has(nameKey(r.name)) && !(r.shortCode && one(db, 'SELECT id FROM g_product WHERE short_code = ?', [r.shortCode])) && !r.codes.some((c) => one(db, 'SELECT id FROM g_code WHERE code = ?', [c])));
  if (save === 'true') fresh.forEach((r) => {
    const id = insert(db, 'g_product', {
      name: r.name, local_name: r.localName, short_code: r.shortCode, plu: null, category: r.category, brand: r.brand, hsn: r.hsn, rate: hundredths(r.gstRate), mrp: paise(r.mrp), price: paise(r.sellingPrice),
      cost: r.costPrice === null ? null : paise(r.costPrice), unit: r.unit, active: r.onSale ? 1 : 0,
    });
    r.codes.forEach((code) => insert(db, 'g_code', { product_id: id, code }));
    if (r.stock) addMove(db, now, { product_id: id, kind: 'count', quantity: r.stock, note: 'Opening stock (product import)' });
  });
  const used = Object.values(map);
  return {
    saved: save === 'true', new: fresh.length, skipped: rows.length - fresh.length, withStock: fresh.filter((r) => r.stock).length,
    columns: HEADINGS.filter(([field]) => field in map).map(([field, heading]) => `${heading} (${table[at][map[field]].trim()})`),
    ignored: table[at].filter((h, n) => h.trim() && !used.includes(n)).map((h) => h.trim()).slice(0, 20), sample: fresh.slice(0, 5).map((r) => `${r.name}: MRP ₹${r.mrp}, price ₹${r.sellingPrice}, GST ${r.gstRate}%`),
  };
}
export const importSample = () => ({
  file: 'products-sample.csv', type: 'text/csv',
  text: `\ufeff${[HEADINGS.map((h) => h[1]).join(','), 'Parle-G Biscuit 100 g,પાર્લે-જી બિસ્કિટ 100 ગ્રામ,,,Biscuits,Parle,piece,1905,5,10,10,8.75,48,yes', 'Kolam rice loose,કોલમ ચોખા છૂટા,,101,Rice,,kg,1006,0,60,58,50,25,yes'].join('\n')}\n`,
});

// The price sheet: only MRP, selling price, cost price and On sale are read back.
export function priceSheet(db, { waiting }) {
  const few = waiting === 'true';
  const rows = db.all(`SELECT * FROM g_product ${few ? 'WHERE active = 0' : ''} ORDER BY category IS NULL, category COLLATE NOCASE, name COLLATE NOCASE, id`)
    .map((p) => [p.id, cell(p.name), cell(p.local_name), cell(p.category), p.unit, p.rate / 100, money(p.mrp), money(p.price), p.cost === null ? '' : money(p.cost), p.active ? 'yes' : 'no'].join(','));
  return { file: few ? 'grocery-prices-to-check.csv' : 'grocery-price-sheet.csv', type: 'text/csv', text: `\ufeff${['Id,Name,Local name,Category,Unit,GST %,MRP,Selling price,Cost price,On sale', ...rows].join('\n')}\n` };
}
function priceRow(value) {
  const [mrp, price, cost] = ['mrp', 'selling price', 'cost price'].map((c) => moneyCell(value(c)));
  if (!(mrp > 0)) bad('Enter the MRP (more than 0).');
  if (mrp > 1000000) bad('The MRP can be at most ₹10,00,000.');
  if (!(price > 0)) bad('Enter the selling price (more than 0).');
  if (cost === undefined) bad('The cost price must be a number, or empty.');
  if (cost !== null && cost < 0) bad('The cost price cannot be below 0.');
  const onSale = yesNo(value('on sale')) ?? bad('On sale must be yes or no.');
  if (paise(price) > paise(mrp)) bad('The selling price cannot be more than the MRP.');
  return { mrp: paise(mrp), price: paise(price), cost: cost === null ? null : paise(cost), active: onSale ? 1 : 0 };
}
export function savePrices(db, { csv }) {
  if (!text(csv)) bad('The file is empty. Download the price sheet, fill it in Excel and upload it again.');
  const [head, ...lines] = parseCsv(csv);
  const header = (head ?? []).map((h) => h.trim().toLowerCase());
  if (['id', 'mrp', 'selling price', 'on sale'].some((n) => !header.includes(n))) bad('The first row must have the columns Id, MRP, Selling price and On sale, as in the downloaded sheet.');
  if (lines.length > 3000) bad('Upload at most 3000 rows at a time.');
  if (!lines.length) bad('The sheet has no products. Fill the rows under the first row.');
  const [seen, errors, rows] = [new Set(), [], []];
  lines.forEach((r, i) => {
    const value = (column) => r[header.indexOf(column)] ?? '';
    const [line, id] = [i + 2, /^\d+$/.test(value('id').trim()) ? Number(value('id')) : null];
    const problem = said(() => {
      if (id === null) bad('The Id must be the number from the downloaded sheet.');
      if (seen.has(id)) bad(`Product ${id} is in the sheet twice.`);
      seen.add(id);
      rows.push({ line, id, row: priceRow(value) });
    });
    if (problem) errors.push({ line, message: problem });
  });
  const products = new Map(db.all('SELECT * FROM g_product').map((p) => [p.id, p]));
  rows.filter((r) => !products.has(r.id)).forEach((r) => errors.push({ line: r.line, message: `No product of this store has Id ${r.id}.` }));
  if (errors.length) wrongRows('Nothing was changed. Fix these rows and upload the sheet again.', errors);
  const changed = rows.filter(({ id, row }) => Object.entries(row).some(([k, v]) => products.get(id)[k] !== v));
  changed.forEach(({ id, row }) => change(db, 'g_product', id, row));
  return { updated: changed.length, onSale: rows.filter((r) => r.row.active).length };
}
