// P6-06c (Mahesh, 15 Dec 2026): fills the shared product catalog from Open Food Facts India.
//
//   node scripts/catalog/off-india.mjs --pages 20 --out off-india.json
//   node scripts/catalog/off-india.mjs --from off-india.json --upload https://your-pos-site
//
// Step 1 reads products sold in India from the Open Food Facts search API (100 a page, one page every 7 seconds, as
// Open Food Facts asks of scripts) and writes the rows that map to an HSN and GST (see offMap.mjs).
// Step 2 signs in as the platform owner (POS_PLATFORM_EMAIL and POS_PLATFORM_PASSWORD) and sends the rows to
// POST /api/catalog/import, 1000 at a time. Rows already checked by the platform owner or approved from shops are kept.
// Set OFF_USER_AGENT to "AppName/1.0 (your contact)" so Open Food Facts can reach you about heavy use.
// Data: Open Food Facts, openfoodfacts.org, under the Open Database Licence (ODbL); say so wherever it is shown.
import { readFileSync, writeFileSync } from 'node:fs';
import { batches, toRows } from './offMap.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const FIELDS = 'code,product_name,product_name_en,product_name_gu,brands,quantity,categories_tags';

async function fetchPages(pages) {
  const agent = process.env.OFF_USER_AGENT ?? 'AllInOnePOS-catalog/1.0';
  const products = [];
  for (let page = 1; page <= pages; page += 1) {
    const url = `https://world.openfoodfacts.org/api/v2/search?countries_tags_en=india&fields=${FIELDS}&page_size=100&page=${page}`;
    const res = await fetch(url, { headers: { 'User-Agent': agent } });
    if (!res.ok) throw new Error(`Open Food Facts answered ${res.status} for page ${page}`);
    const body = await res.json();
    const list = Array.isArray(body.products) ? body.products : [];
    products.push(...list);
    console.log(`page ${page}: ${list.length} products`);
    if (list.length < 100) break;
    await sleep(7000);
  }
  return products;
}

async function signIn(site) {
  const email = process.env.POS_PLATFORM_EMAIL;
  const password = process.env.POS_PLATFORM_PASSWORD;
  if (!email || !password) throw new Error('Set POS_PLATFORM_EMAIL and POS_PLATFORM_PASSWORD to upload.');
  const res = await fetch(`${site}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Sign-in failed (${res.status}).`);
  const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

async function upload(site, rows) {
  const cookie = await signIn(site);
  const total = { added: 0, updated: 0, kept: 0, rejected: 0 };
  for (const [index, items] of batches(rows).entries()) {
    const res = await fetch(`${site}/api/catalog/import`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ source: 'off', items }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Batch ${index + 1} refused (${res.status}): ${body.message ?? ''}`);
    for (const key of Object.keys(total)) total[key] += body[key] ?? 0;
    for (const problem of body.problems ?? []) console.log(`batch ${index + 1}: ${problem}`);
  }
  console.log(`Added ${total.added}, updated ${total.updated}, kept ${total.kept}, rejected ${total.rejected}.`);
}

const from = arg('from');
let rows;
if (from) {
  rows = JSON.parse(readFileSync(from, 'utf8')).rows;
} else {
  const products = await fetchPages(Number(arg('pages', '20')));
  const result = toRows(products);
  rows = result.rows;
  const out = arg('out', 'off-india.json');
  writeFileSync(out, JSON.stringify({ source: 'Open Food Facts (openfoodfacts.org), ODbL', fetchedAt: new Date().toISOString(), rows }, null, 1));
  console.log(`${rows.length} rows written to ${out}; skipped ${JSON.stringify(result.skipped)}.`);
}
const site = arg('upload');
if (site) await upload(site.replace(/\/+$/, ''), rows);
