// LOAD1 (22 Dec 2026): a busy grocery shop: many counters save bills at the same moment. Every bill must be saved once, with
// numbers that have no gap and no repeat. Never run it against production: it saves real bills.
//   node loadtest/grocery-busy.mjs <owner email> <password> [counters 8] [bills per counter 25] [lines per bill 12]
// BASE_URL is the server (default http://localhost:8080). The shop needs a few products.
const base = process.env.BASE_URL ?? 'http://localhost:8080';
const [, , email, password, counters = '8', bills = '25', size = '12'] = process.argv;
if (!email || !password) throw new Error('Give the owner email and password.');

const json = { 'Content-Type': 'application/json' };
async function signIn() {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: json, body: JSON.stringify({ email, password }) });
  if (!res.ok) throw new Error(`Sign-in failed: ${res.status}`);
  return res.headers.getSetCookie().map((v) => v.split(';')[0]).join('; ');
}

const cookies = [];
for (let i = 0; i < Number(counters); i += 1) cookies.push(await signIn());
const products = await (await fetch(`${base}/api/retail/products`, { headers: { cookie: cookies[0] } })).json();
const times = [];
const numbers = [];
const refused = {};
await Promise.all(cookies.map(async (cookie, k) => {
  for (let n = 0; n < Number(bills); n += 1) {
    const lines = Array.from({ length: Number(size) }, (_, i) => ({ productId: products[(i * 7 + n + k) % products.length].id, quantity: 1 + (i % 3) }));
    const start = performance.now();
    const res = await fetch(`${base}/api/retail/sales`, { method: 'POST', headers: { ...json, cookie }, body: JSON.stringify({ lines, cash: 9999999 }) });
    const body = await res.json().catch(() => null);
    times.push(performance.now() - start);
    if (res.ok) numbers.push(body.number);
    else refused[res.status] = (refused[res.status] ?? 0) + 1;
  }
}));
times.sort((a, b) => a - b);
numbers.sort((a, b) => a - b);
const at = (part) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * part))]);
const result = {
  bills: numbers.length, refused, repeated: numbers.length - new Set(numbers).size,
  gaps: numbers.length ? numbers.at(-1) - numbers[0] + 1 - numbers.length : 0, p50: at(0.5), p95: at(0.95), slowest: at(1),
};
console.log(result);
if (Object.keys(refused).length > 0 || result.repeated > 0 || result.gaps > 0) process.exitCode = 1;
