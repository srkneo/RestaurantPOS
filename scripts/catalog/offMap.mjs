// P6-06c (Mahesh, 15 Dec 2026): turns Open Food Facts products into rows for POST /api/catalog/import.
// Only products whose category maps clearly to an HSN and a GST rate are kept; the rest are skipped and counted.
// HSN and GST follow the GST rates in force since 22 Sep 2025 and match the starter list (RetailStarterCatalog.cs).
// They are a starting point: the platform owner checks them. Open Food Facts data is under the ODbL licence.

// The first matching Open Food Facts category tag wins, so put the narrow tags first.
export const CATEGORY_MAP = [
  { tags: ['en:instant-noodles', 'en:noodles'], category: 'Noodles, sauces and ready mixes', hsn: '1902', gst: 5 },
  { tags: ['en:ketchup', 'en:tomato-sauces'], category: 'Noodles, sauces and ready mixes', hsn: '2103', gst: 5 },
  { tags: ['en:biscuits', 'en:cookies', 'en:crackers'], category: 'Biscuits, namkeen and chocolates', hsn: '1905', gst: 5 },
  { tags: ['en:chocolates', 'en:milk-chocolates', 'en:dark-chocolates'], category: 'Biscuits, namkeen and chocolates', hsn: '1806', gst: 5 },
  { tags: ['en:crisps', 'en:potato-crisps', 'en:chips-and-fries'], category: 'Biscuits, namkeen and chocolates', hsn: '2005', gst: 5 },
  { tags: ['en:breakfast-cereals', 'en:cornflakes'], category: 'Tea, coffee and breakfast', hsn: '1904', gst: 5 },
  { tags: ['en:rolled-oats', 'en:oat-flakes'], category: 'Tea, coffee and breakfast', hsn: '1104', gst: 5 },
  { tags: ['en:teas', 'en:black-teas', 'en:green-teas'], category: 'Tea, coffee and breakfast', hsn: '0902', gst: 5 },
  { tags: ['en:instant-coffees'], category: 'Tea, coffee and breakfast', hsn: '2101', gst: 5 },
  { tags: ['en:jams', 'en:fruit-jams'], category: 'Tea, coffee and breakfast', hsn: '2007', gst: 5 },
  { tags: ['en:honeys'], category: 'Tea, coffee and breakfast', hsn: '0409', gst: 5 },
  { tags: ['en:ghee', 'en:clarified-butters'], category: 'Oil and ghee', hsn: '0405', gst: 5 },
  { tags: ['en:sunflower-oils'], category: 'Oil and ghee', hsn: '1512', gst: 5 },
  { tags: ['en:mustard-oils'], category: 'Oil and ghee', hsn: '1514', gst: 5 },
  { tags: ['en:coconut-oils'], category: 'Oil and ghee', hsn: '1513', gst: 5 },
  { tags: ['en:soybean-oils'], category: 'Oil and ghee', hsn: '1507', gst: 5 },
  { tags: ['en:butters'], category: 'Milk, bread and eggs', hsn: '0405', gst: 5 },
  { tags: ['en:cheeses'], category: 'Milk, bread and eggs', hsn: '0406', gst: 5 },
  { tags: ['en:sodas', 'en:carbonated-drinks', 'en:colas'], category: 'Drinks and water', hsn: '2202', gst: 40 },
  { tags: ['en:fruit-juices', 'en:juices-and-nectars'], category: 'Drinks and water', hsn: '2009', gst: 5 },
  { tags: ['en:mineral-waters', 'en:spring-waters', 'en:waters'], category: 'Drinks and water', hsn: '2201', gst: 5 },
  { tags: ['en:salts', 'en:table-salts'], category: 'Atta, rice, sugar and salt', hsn: '2501', gst: 0 },
  { tags: ['en:basmati-rices', 'en:rices'], category: 'Atta, rice, sugar and salt', hsn: '1006', gst: 5 },
  { tags: ['en:wheat-flours'], category: 'Atta, rice, sugar and salt', hsn: '1101', gst: 5 },
  { tags: ['en:sugars', 'en:white-sugars'], category: 'Atta, rice, sugar and salt', hsn: '1701', gst: 5 },
  { tags: ['en:spices', 'en:spice-mixes'], category: 'Masala and spices', hsn: '0910', gst: 5 },
];

export function validEan13(code) {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}

const clean = (value) => (typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ') : null);

export function categoryOf(tags) {
  const list = Array.isArray(tags) ? tags : [];
  return CATEGORY_MAP.find((entry) => entry.tags.some((tag) => list.includes(tag))) ?? null;
}

// "Maggi" + "Masala Noodles" + "70 g" -> "Maggi Masala Noodles 70 g"; nothing is added twice.
export function nameOf(name, brand, quantity) {
  let full = name;
  if (brand && !full.toLowerCase().includes(brand.toLowerCase())) full = `${brand} ${full}`;
  if (quantity && !full.toLowerCase().includes(quantity.toLowerCase())) full = `${full} ${quantity}`;
  return full.slice(0, 200);
}

// One Open Food Facts product to an import row, or { skip: reason }.
export function toRow(product) {
  const code = clean(product?.code) ?? '';
  if (!validEan13(code)) return { skip: 'barcode' };
  const name = clean(product.product_name_en) ?? clean(product.product_name);
  if (!name) return { skip: 'name' };
  const mapped = categoryOf(product.categories_tags);
  if (!mapped) return { skip: 'category' };
  const brand = clean((product.brands ?? '').split(',')[0]);
  const quantity = clean(product.quantity);
  return {
    row: {
      barcode: code,
      name: nameOf(name, brand, quantity),
      localName: clean(product.product_name_gu)?.slice(0, 200) ?? null,
      brand: brand?.slice(0, 100) ?? null,
      packSize: quantity?.slice(0, 40) ?? null,
      unit: 'pack',
      category: mapped.category,
      hsn: mapped.hsn,
      gstRate: mapped.gst,
      mrp: null,
    },
  };
}

// Rows for many products: the first row per barcode wins; skipped products are counted by reason.
export function toRows(products) {
  const rows = [];
  const seen = new Set();
  const skipped = { barcode: 0, name: 0, category: 0, twice: 0 };
  for (const product of products) {
    const result = toRow(product);
    if (result.skip) skipped[result.skip] += 1;
    else if (seen.has(result.row.barcode)) skipped.twice += 1;
    else {
      seen.add(result.row.barcode);
      rows.push(result.row);
    }
  }
  return { rows, skipped };
}

export function batches(rows, size = 1000) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
