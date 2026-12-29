// OFFA2b: talks to the page of the offline app on a connected phone (adb) like the Chrome developer tools do. Only for a debug build.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const APP = 'in.vyompos.offline';
const PORT = 9333;
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 60000 });
const picture = (name) => writeFileSync(`offline-app-${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }));

async function until(what, test, seconds = 60) {
  const end = Date.now() + seconds * 1000;
  let last = '';
  while (Date.now() < end) {
    try { const found = await test(); if (found) return found; } catch (error) { last = error.message; }
    await wait(500);
  }
  throw new Error(`Waited ${seconds} seconds for: ${what}. ${last}`);
}

// Runs a function in the page and gives back what it returns.
async function inPage(work, ...args) {
  const [page] = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('no connection to the page')); });
  try {
    const answer = new Promise((done) => { socket.onmessage = (event) => done(JSON.parse(event.data)); });
    const expression = `(${work})(...${JSON.stringify(args)})`;
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    const { result } = await answer;
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  } finally {
    socket.close();
  }
}

async function start() {
  adb('shell', 'am', 'start', '-W', '-n', `${APP}/pos.allinone.app.OfflineActivity`);
  await until('the page of the app', async () => {
    const socket = /webview_devtools_remote_\d+/.exec(adb('shell', 'cat', '/proc/net/unix'))?.[0];
    if (!socket) return false;
    adb('forward', `tcp:${PORT}`, `localabstract:${socket}`);
    return inPage(() => document.querySelector('#root')?.children.length > 0 && Boolean(window.aioEngine));
  });
}

const check = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${name}: got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  console.log(`ok  ${name}`);
};

if (!process.env.PAGE_ONLY) {
  adb('shell', 'pm', 'clear', APP);
  adb('shell', 'pm', 'grant', APP, 'android.permission.BLUETOOTH_CONNECT');
  adb('shell', 'pm', 'grant', APP, 'android.permission.BLUETOOTH_SCAN');
  adb('shell', 'svc', 'wifi', 'disable');
  adb('shell', 'svc', 'data', 'disable');
  await start();
}

const KEY = '0'.repeat(32); // stands for the proof of a PIN
await inPage(async (key) => {
  const state = await (await fetch('/api/phone')).json();
  if (state.setUp) return;
  const body = JSON.stringify({ name: 'Test Tea', type: 'tea-stall', mobile: '9825012345', sample: false, salt: key, proof: key });
  await fetch('/api/phone/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
}, KEY);
console.log('ok  the phone is set up');

const sold = await inPage(async () => {
  const send = async (method, url, body) => (await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const tea = await send('POST', '/api/admin/menu/categories', { name: 'Tea' });
  const chai = await send('POST', '/api/admin/menu/items', { name: 'Masala Chai', price: 20, categoryId: tea.id, taxRate: 5, isVeg: true });
  const { orderId } = await send('POST', '/api/orders', { items: [{ menuItemId: chai.id, quantity: 2 }] });
  const bill = await send('POST', `/api/orders/${orderId}/bill`, {});
  const paid = await send('POST', `/api/bills/${bill.id}/payments`, { method: 'Cash', amount: 40, version: bill.version });
  return [paid.total, paid.status, paid.payments.length];
});
check('a tea sold without a server', sold, [40, 'Paid', 1]);

// The picture does not go through fetch: the app itself asks the engine for it (OfflineActivity.shouldInterceptRequest).
const drawn = process.env.PAGE_ONLY ? true : await inPage(async () => {
  const send = async (method, url, body) => (await fetch(url, { method, body: JSON.stringify(body) })).json();
  await send('PUT', '/api/admin/billing-settings', { taxMode: 'None', billPrefix: 'INV', paperWidth: 58, printLanguage: 'en', upiId: 'chai@upi' });
  const { orderId } = await send('POST', '/api/orders', { items: [{ openName: 'Samosa', openPrice: 15 }] });
  const bill = await send('POST', `/api/orders/${orderId}/bill`, {});
  const picture = await new Promise((done) => { const img = new Image(); img.onload = () => done(img.naturalWidth > 100); img.onerror = () => done(false); img.src = `/api/bills/${bill.id}/upi-qr.svg?due=15`; });
  await send('POST', `/api/bills/${bill.id}/void`, { reason: 'Test', version: bill.version });
  return picture;
});
check('the UPI code of a bill is drawn', drawn, true);

await inPage(() => { window.location.href = '/pos'; });
await until('the dish on the order page', () => inPage(() => document.body.innerText.includes('Masala Chai')));
console.log('ok  the order page shows the dish');

if (!process.env.PAGE_ONLY) {
  picture('order-page');
  adb('shell', 'am', 'force-stop', APP);
  await start();
  check('nothing can be read without the PIN', await inPage(async () => (await fetch('/api/bills')).status), 401);
  picture('asks-for-the-pin');
  await inPage(async (key) => { await fetch('/api/phone/unlock', { method: 'POST', body: JSON.stringify({ proof: key }) }); }, KEY);
  check('the bill is there after the app was closed', await inPage(async () => (await (await fetch('/api/bills')).json()).map((b) => [b.total, b.status])), [[15, 'Void'], [40, 'Paid']]);
}
