// OFFA20e: our server reads a photographed supplier's bill (online.js); here the names on it find the products of this shop, by the same rules as the
// server for an online shop (BillNameMatch in Modules/Retail/RetailBillPhoto.cs).
import { change, one } from '../store.js';
import { product } from './shelf.js';

const [SURE, NEAR, MOST] = [0.75, 0.34, 1000];
const UNITS = {
  gm: 'g', gms: 'g', gram: 'g', grams: 'g', kgs: 'kg', ltr: 'l', ltrs: 'l', lt: 'l', litre: 'l', liter: 'l', mls: 'ml',
  ગ્રામ: 'g', ग्राम: 'g', કિલો: 'kg', કિગ્રા: 'kg', किलो: 'kg', किग्रा: 'kg', લિટર: 'l', लीटर: 'l', મિલી: 'ml', मिली: 'ml',
};

// "AMUL BUTTER 100GM" and "Amul Butter 100 g" are the same words.
export function wordsOf(name) {
  let [text, before] = ['', ' '];
  for (const c of String(name ?? '').toLowerCase()) {
    const kind = /\p{Nd}/u.test(c) || (c === '.' && before === '1') ? '1' : /[\p{L}\p{Mn}\p{Mc}]/u.test(c) ? 'a' : ' ';
    text += (kind === before ? '' : ' ') + (kind === ' ' ? '' : c);
    before = kind;
  }
  return new Set(text.split(' ').filter(Boolean).map((w) => (Object.hasOwn(UNITS, w) ? UNITS[w] : w.replace(/^\.+|\.+$/g, ''))).filter(Boolean));
}
// 1 = the same words, 0 = none in common. Another size (100 g, 500 g) is another product.
export function score(a, b) {
  if (!a.size || !b.size) return 0;
  const same = (2 * [...a].filter((w) => b.has(w)).length) / (a.size + b.size);
  const [x, y] = [a, b].map((words) => [...words].filter((w) => /^\p{Nd}/u.test(w)).sort().join(' '));
  return x && y && x !== y ? same * 0.5 : same;
}

// The answer of the server with our products: sure enough to fill in, or near names to pick from.
export function matchBill(db, bill, now) {
  const known = db.all('SELECT id, name, local_name, bill_names FROM g_product WHERE active = 1')
    .map((p) => ({ id: p.id, name: p.name, words: [p.name, p.local_name, ...(p.bill_names ?? '').split('\n')].map(wordsOf).filter((w) => w.size) }));
  const lines = (Array.isArray(bill?.lines) ? bill.lines : []).filter((l) => l?.name && l.quantity > 0 && l.rate > 0).slice(0, 200).map(({ barcode, ...line }) => {
    const words = wordsOf(line.name);
    const near = known.map((k) => ({ id: k.id, name: k.name, score: Math.max(0, ...k.words.map((w) => score(words, w))) })).filter((k) => k.score >= NEAR)
      .sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1)).slice(0, 5);
    const code = barcode ? one(db, 'SELECT c.product_id AS id FROM g_code c JOIN g_product p ON p.id = c.product_id WHERE c.code = ? AND p.active = 1', [barcode])?.id : null;
    // Two products that fit equally well: a person picks.
    const sure = code ?? (near.length && near[0].score >= SURE && (near.length === 1 || near[0].score - near[1].score > 0.05) ? near[0].id : null);
    return { ...line, product: sure ? product(db, sure, now) : null, choices: near.map(({ id, name }) => ({ id, name })) };
  });
  return { ...bill, lines };
}

// The names somebody picked a product for are known on the next bill.
export function rememberNames(db, { names }) {
  (Array.isArray(names) ? names : []).filter((n) => String(n?.name ?? '').trim() && n.name.length <= 200).slice(0, 200).forEach(({ name, productId }) => {
    const p = one(db, 'SELECT id, bill_names FROM g_product WHERE id = ?', [productId ?? 0]);
    if (!p) return;
    const words = name.split(/\s+/).filter(Boolean).join(' ');
    const all = [words, ...(p.bill_names ?? '').split('\n').filter((n) => n && n.toLowerCase() !== words.toLowerCase())];
    while (all.reduce((sum, n) => sum + n.length + 1, 0) > MOST) all.pop();
    change(db, 'g_product', p.id, { bill_names: all.join('\n') });
  });
}
