// P6-06c (Mahesh, 15 Dec 2026): run with  node --test scripts/catalog/offMap.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY_MAP, batches, categoryOf, nameOf, toRow, toRows, validEan13 } from './offMap.mjs';

const maggi = {
  code: '8900000001019', product_name: 'Masala Noodles', product_name_gu: 'મસાલા નૂડલ્સ', brands: 'Maggi, Nestle', quantity: '70 g',
  categories_tags: ['en:plant-based-foods', 'en:instant-noodles'],
};

test('maps a product with a known category', () => {
  assert.deepEqual(toRow(maggi).row, {
    barcode: '8900000001019', name: 'Maggi Masala Noodles 70 g', localName: 'મસાલા નૂડલ્સ', brand: 'Maggi', packSize: '70 g', unit: 'pack',
    category: 'Noodles, sauces and ready mixes', hsn: '1902', gstRate: 5, mrp: null,
  });
  assert.equal(toRow({ ...maggi, categories_tags: ['en:colas'] }).row.gstRate, 40);
  assert.equal(toRow({ ...maggi, categories_tags: ['en:table-salts'] }).row.gstRate, 0);
});

test('skips what cannot be checked (negative)', () => {
  assert.deepEqual(toRow({ ...maggi, code: '8900000001018' }), { skip: 'barcode' });
  assert.deepEqual(toRow({ ...maggi, code: '12345678' }), { skip: 'barcode' });
  assert.deepEqual(toRow({ ...maggi, product_name: ' ' }), { skip: 'name' });
  assert.deepEqual(toRow({ ...maggi, categories_tags: ['en:frozen-pizzas'] }), { skip: 'category' });
  assert.deepEqual(toRow({ ...maggi, categories_tags: undefined }), { skip: 'category' });
  assert.equal(toRow(null).skip, 'barcode');
});

test('builds names without repeating the brand or pack size', () => {
  assert.equal(nameOf('Maggi Masala Noodles 70 g', 'Maggi', '70 g'), 'Maggi Masala Noodles 70 g');
  assert.equal(nameOf('Toor Dal', null, null), 'Toor Dal');
  assert.equal(nameOf('x'.repeat(250), 'B', '1 kg').length, 200);
});

test('keeps the first row per barcode and counts the skipped ones', () => {
  const result = toRows([maggi, { ...maggi, product_name: 'Again' }, { ...maggi, code: '1' }, { ...maggi, code: '8900000001026', categories_tags: [] }]);
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.skipped, { barcode: 1, name: 0, category: 1, twice: 1 });
});

test('every mapping uses a GST slab and a 4-digit HSN; batches of 1000', () => {
  for (const entry of CATEGORY_MAP) {
    assert.ok([0, 5, 18, 40].includes(entry.gst), entry.hsn);
    assert.match(entry.hsn, /^\d{4}$/);
  }
  assert.equal(categoryOf(['en:noodles']).hsn, '1902');
  assert.equal(validEan13('8901725200107'), true);
  assert.deepEqual(batches(Array.from({ length: 2500 }, (_, i) => i)).map((b) => b.length), [1000, 1000, 500]);
});
