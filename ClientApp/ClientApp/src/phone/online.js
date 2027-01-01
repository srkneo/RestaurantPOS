// OFFA20: the shop is in the phone; a few things need our server. Only what such a thing needs goes there, never the shop.
// Without internet, or when the server does not answer, the page gets "This needs internet" in its own language.
import { phoneWord } from './words.js';

const SERVER = 'https://vyompos.in';
const said = (status, title) => ({ status, body: { title } });
const lang = (page) => { try { return page.localStorage.getItem('pos.lang'); } catch { return null; } };

// Our server counts the menu scans of a phone by a number that says nothing about the shop.
function phoneNumber(page) {
  const made = () => [...page.crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try {
    const kept = page.localStorage.getItem('phone-id') ?? made();
    page.localStorage.setItem('phone-id', kept);
    return kept;
  } catch {
    return made();
  }
}

// The Android side (PhoneAbout.kt): the version, a fingerprint of the phone, and whether it came from the Play Store.
export const aboutPhone = (page) => { try { return JSON.parse(page.AioPhone.about()); } catch { return {}; } };

// OFFA9: what = '' (how long is it paid?) or '/claim' (I have paid) or '/play' (paid in the Play Store). status 0: no answer, with the words for the page.
export async function askLicence(page, send, what, facts) {
  const { version, number } = aboutPhone(page);
  const nothing = said(0, phoneWord(lang(page), 'needsInternet'));
  if (page.navigator?.onLine === false) return nothing;
  try {
    const res = await send(`${page.phoneServer ?? SERVER}/api/offline-app/licence${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...facts, phone: phoneNumber(page), machine: number, version }) });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return nothing;
  }
}

// Gives { status, body } like the engine.
export async function scanMenu(page, send, form) {
  return readPhotos(page, send, form, 'menu-scan', { many: 'scanMany', later: 'scanLater' });
}
// OFFA20e: a supplier's bill. The page of supplier bills reads the words from message, and takes 503 for "not set up".
export async function scanBill(page, send, form) {
  const { status, body } = await readPhotos(page, send, form, 'bill-scan', { many: 'billMany', later: 'billLater' });
  return status === 200 ? { status, body } : { status: status === 503 ? 502 : status, body: { message: body.title ?? body.message } };
}
async function readPhotos(page, send, form, address, words) {
  if (page.navigator?.onLine === false) return said(503, phoneWord(lang(page), 'needsInternet'));
  let res;
  try {
    res = await send(`${page.phoneServer ?? SERVER}/api/offline-app/${address}?phone=${phoneNumber(page)}`, { method: 'POST', body: form });
  } catch {
    // A page cannot see why this failed: no internet, or a server that does not know this address yet (first try of the owner, 29 Dec: Wi-Fi was on).
    const there = await send(`${page.phoneServer ?? SERVER}/`, { mode: 'no-cors', cache: 'no-store' }).then(() => true, () => false);
    return said(503, phoneWord(lang(page), there ? words.later : 'needsInternet'));
  }
  const body = await res.json().catch(() => null);
  if (res.ok) return { status: 200, body };
  if (res.status === 429) return said(429, phoneWord(lang(page), words.many));
  // 400: what is wrong with the photos. Anything else, also a server that does not know this address yet: later.
  return (res.status === 400 && body?.errors) || (res.status === 422 && body?.message) || (res.status === 400 && body?.message) ? { status: res.status, body } : said(res.status, phoneWord(lang(page), words.later));
}

// OFFA19d: the name behind a maker's barcode, from the shared catalog; only the barcode goes out.
export async function askBarcode(page, send, code) {
  const nothing = { status: 503, body: { message: phoneWord(lang(page), 'needsInternet') } };
  if (page.navigator?.onLine === false) return nothing;
  try {
    const res = await send(`${page.phoneServer ?? SERVER}/api/offline-app/barcode/${encodeURIComponent(code)}?phone=${phoneNumber(page)}`);
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return nothing;
  }
}

// OFFA20a: photos of dishes from Pixabay. what = '?q=words' or '/number'; the answer has the words for the page in message.
export async function askPhotos(page, send, what) {
  const nothing = { status: 503, body: { message: phoneWord(lang(page), 'needsInternet') } };
  if (page.navigator?.onLine === false) return nothing;
  try {
    const res = await send(`${page.phoneServer ?? SERVER}/api/offline-app/photos${what}${what.includes('?') ? '&' : '?'}phone=${phoneNumber(page)}`);
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return nothing;
  }
}

// OFFA20a: an error of the app: its text, the page and the version, never anything of the shop. Without internet up to 20 wait in the phone.
const ERRORS = 'phone-errors';
export async function tellErrors(page, send, report = null) {
  const kept = () => { try { return JSON.parse(page.localStorage.getItem(ERRORS)) ?? []; } catch { return []; } };
  const keep = (list) => { try { page.localStorage.setItem(ERRORS, JSON.stringify(list)); } catch { /* the phone is full */ } };
  if (report) keep([...kept(), report].slice(-20));
  if (page.navigator?.onLine === false || page.phoneTelling) return;
  page.phoneTelling = true;
  try {
    for (let next = kept()[0], tries = 0; next && tries < 20; next = kept()[0], tries += 1) {
      const { status } = await send(`${page.phoneServer ?? SERVER}/api/offline-app/errors`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
      if (status === 429 || status >= 500) return;
      keep(kept().slice(1));
    }
  } catch { /* later */ } finally {
    page.phoneTelling = false;
  }
}

// OFFA20b: the Help box has its answers in the phone. With internet: the AI helper, answers that were added later, and the questions that found none.
const HELP = { 'GET /api/help/ai': 'help-ai', 'POST /api/help/ai': 'help-ai', 'POST /api/help/questions': 'questions', 'GET /api/public/guide/help-answers': 'help-answers' };
export const helpAddress = (method, path) => HELP[`${method.toUpperCase()} ${path}`] ?? null;
export async function askHelp(page, send, address, body) {
  if (page.navigator?.onLine === false) return { status: 503, body: null };
  const [phone, url] = [phoneNumber(page), `${page.phoneServer ?? SERVER}/api/offline-app/${address}`];
  try {
    const res = await (body ? send(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, phone, version: aboutPhone(page).version }) }) : send(`${url}?phone=${phone}`));
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 503, body: null };
  }
}

// The user guide is on our website; the browser of the phone shows it. null = no internet.
export const guideOutside = (page, href) => (page.navigator?.onLine === false ? null : (page.phoneServer ?? SERVER) + href);

// OFFA20f: the support details of the page About, and the feedback of this shop. Both give null when there is no answer.
export async function askSupport(page, send) {
  if (page.navigator?.onLine === false) return null;
  try {
    const res = await send(`${page.phoneServer ?? SERVER}/api/offline-app/support`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
export async function sendFeedback(page, send, ask) {
  if (page.navigator?.onLine === false) return null;
  try {
    const res = await send(`${page.phoneServer ?? SERVER}/api/licence/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...ask, deviceId: phoneNumber(page) }), signal: AbortSignal.timeout(8000) });
    return res.ok ? (await res.json()).lines : null;
  } catch {
    return null;
  }
}

// OFFA20c: one bill that its guest may open, and the stars of the guests. null: no answer, so it is tried again later.
async function guestCall(page, send, address, body) {
  if (page.navigator?.onLine === false) return null;
  try {
    return await send(`${page.phoneServer ?? SERVER}/api/offline-app/bills${address}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, phone: phoneNumber(page) }) });
  } catch {
    return null;
  }
}
// true: done with this bill, also when our server never takes it (400).
export const sendBill = async (page, send, body) => [204, 400].includes((await guestCall(page, send, '', body))?.status);
export async function askRatings(page, send, body) {
  const res = await guestCall(page, send, '/ratings', body);
  return res?.ok ? res.json().catch(() => null) : null;
}
