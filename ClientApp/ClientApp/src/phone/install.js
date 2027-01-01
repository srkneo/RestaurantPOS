// OFFA2a: in the offline Android app every /api call of the pages is answered on the phone. Nothing leaves the phone, also when it has internet.
import { createEngine } from './engine.js';
import { phoneDb } from './phoneDb.js';
import { aboutPhone, askBarcode, askLicence, askHelp, askPhotos, askRatings, askSupport, guideOutside, helpAddress, scanBill, scanMenu, sendBill, sendFeedback, tellErrors } from './online.js';
import { proofOf } from './pin.js';
import { phoneWord } from './words.js';

const LOCAL = /^\/(api|orderHub)(\/|$|\?)/;

const toText = (bytes) => { let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(text); };
const toBytes = (data) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

// A photo or logo comes as a form with one file; the engine gets it as { file: base64 }.
async function sentWith(init) {
  if (typeof init?.body?.get !== 'function') return bodyOf(init);
  const file = init.body.get('file');
  return { file: typeof file?.arrayBuffer === 'function' ? toText(new Uint8Array(await file.arrayBuffer())) : null };
}

function bodyOf(init) {
  if (typeof init?.body !== 'string' || !init.body) return undefined;
  try { return JSON.parse(init.body); } catch { return undefined; }
}

// OFFA9b: the payment of the Play Store that our server has.
function taken(page, token) {
  try {
    if (token) page.localStorage.setItem('phone-play', token);
    return page.localStorage.getItem('phone-play');
  } catch {
    return null;
  }
}

// Open until the app is closed, or until somebody signs out: a page that loads again does not ask for the PIN again.
function sessionOf(page) {
  const KEY = 'phone-open';
  return {
    confirmed: false,
    finger: false,
    // true: the owner; a number: one of the staff (staff.js).
    get: () => { const open = page.sessionStorage.getItem(KEY); return open === 'yes' || Number(open) || false; },
    set: (open) => { if (open) page.sessionStorage.setItem(KEY, open === true ? 'yes' : String(open)); else page.sessionStorage.removeItem(KEY); },
  };
}

// The PIN of a manager, typed on a cashier's screen, goes to the engine as the same proof as when somebody opens the app.
async function withProof(engine, pathname, body, typed) {
  const pin = ['/api/approvals', '/api/retail/voids'].includes(pathname) ? body?.pin : body?.approverPin ?? typed;
  if (typeof pin !== 'string' || !pin.trim()) return body;
  const { salt } = engine.handle({ url: '/api/phone' }).body;
  const { pin: _, approverPin: __, ...rest } = body ?? {}; // eslint-disable-line no-unused-vars
  return salt ? { ...rest, approverProof: await proofOf(pin.trim(), salt) } : rest;
}

export function installPhone(page = window, bridge = page.AioDb) {
  const session = sessionOf(page);
  // The QR code comes in a bundle of its own, right after the start; the first page does not wait for it.
  let draw = () => { throw new Error('The QR code is not loaded yet.'); };
  import('./qr.js').then((module) => { draw = module.qrSvg; }).catch(() => {});
  const outside = page.fetch.bind(page);
  const tell = (report) => { tellErrors(page, outside, report); };
  const report = (error) => {
    page.console.error('phone engine', error);
    tell({ message: String(error?.message ?? error).slice(0, 500), stack: String(error?.stack ?? '').slice(0, 4000), url: page.location.pathname, source: 'offline engine', version: aboutPhone(page).version });
  };
  const engine = createEngine(phoneDb(bridge), { session, qr: (text) => draw(text), report });
  // OFFA9: once a day by itself, and when the owner presses the button. A no from the server (403) is an answer too.
  const checkLicence = async (what = '', facts = {}) => {
    const mine = engine.licence.ask();
    if (!mine) return { status: 409, body: null };
    const answer = await askLicence(page, outside, what, { ...mine, ...facts });
    if (answer.status !== 200 && (what || answer.status !== 403)) return { status: answer.status || 503, body: { message: answer.body?.message ?? answer.body?.title ?? null } };
    const now = engine.licence.heard(answer);
    page.dispatchEvent(new Event('phone-licence'));
    return { status: 200, body: now };
  };
  // OFFA9b: an app from the Play Store. Google tells what this shop paid there; our server asks Google how long it runs. A payment that our server
  // did not take yet (no internet, Google busy) comes again with the next question, every day and when the page Licence is opened.
  let taking = Promise.resolve();
  const says = (detail) => page.dispatchEvent(new CustomEvent('phone-play', { detail }));
  const takePayments = async (paid) => {
    for (const { token, acknowledged } of paid ?? []) {
      if (acknowledged && token === taken(page)) continue;
      const { status, body } = await checkLicence('/play', { token });
      if (status === 200) taken(page, token);
      says(status === 200 ? { what: 'paid', until: body.paidUntil } : { what: 'later', message: status === 400 || status === 403 ? body?.message : null });
    }
  };
  page.aioPlay = (event) => {
    says(event);
    if (event.paid?.length) taking = taking.then(() => takePayments(event.paid)).catch(report);
  };
  const askPlay = () => {
    const play = engine.licence.play();
    if (play?.on && page.AioPlay && aboutPhone(page).play) page.AioPlay.ask(play.product);
  };
  // OFFA20f: what people wrote to us goes out, and our answers come back.
  const passFeedback = async () => {
    const ask = engine.support.ask(aboutPhone(page).version);
    const lines = ask && await sendFeedback(page, outside, ask);
    if (lines) engine.support.answered(lines);
  };
  // OFFA20c: bills with a link go to our server, right after they are made or changed; the stars of the guests come back.
  let guestsBusy = false;
  const passGuests = async () => {
    if (guestsBusy) return;
    guestsBusy = true;
    try {
      for (let list = engine.guests.bills(), rounds = 0; list && rounds < 25; list = engine.guests.bills(), rounds += 1) {
        for (const bill of list) {
          if (!await sendBill(page, outside, bill.body)) return;
          engine.guests.sent(bill);
        }
      }
      const ask = engine.guests.ask();
      const list = ask && await askRatings(page, outside, ask);
      if (list) engine.guests.heard(list).forEach((low) => page.dispatchEvent(new CustomEvent('phone-rating', { detail: low })));
    } catch (error) {
      report(error);
    } finally {
      guestsBusy = false;
    }
  };
  page.fetch = async (input, init) => {
    const request = typeof input === 'object' && 'method' in input ? input : null;
    const url = new URL(request?.url ?? String(input), page.location.href);
    if (url.origin !== page.location.origin || !LOCAL.test(url.pathname)) return outside(input, init);
    // SCANOFF1: our server reads the photos; the engine then says which dishes are on the menu already.
    if (url.pathname === '/api/admin/menu/scan' && engine.handle({ url: '/api/auth/me' }).status === 200) {
      const read = await scanMenu(page, outside, init?.body);
      if (read.status !== 200) return new Response(JSON.stringify(read.body), { status: read.status, headers: { 'Content-Type': 'application/json' } });
      init = { method: 'POST', body: JSON.stringify(read.body) };
    }
    // OFFA20e: the same for a supplier's bill; the engine finds the products of this shop.
    if (url.pathname === '/api/retail/purchases/photo') {
      const may = engine.handle({ url: '/api/retail/purchases' });
      const read = may.status === 200 ? await scanBill(page, outside, init?.body) : may;
      if (read.status !== 200) return new Response(JSON.stringify(read.body), { status: read.status, headers: { 'Content-Type': 'application/json' } });
      init = { method: 'POST', body: JSON.stringify(read.body) };
    }
    if (url.pathname.startsWith('/api/catalog/barcode/')) {
      const may = engine.handle({ url: '/api/retail/purchases' });
      const { status, body } = may.status === 200 ? await askBarcode(page, outside, decodeURIComponent(url.pathname.split('/').at(-1))) : may;
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname === '/api/client-errors') {
      const seen = bodyOf(init);
      if (seen?.message) tell({ ...seen, source: `offline ${seen.source ?? 'error'}` });
      return new Response(null, { status: 204 });
    }
    const method = init?.method ?? request?.method ?? 'GET';
    const help = helpAddress(method, url.pathname);
    if (help) {
      const open = engine.handle({ url: '/api/auth/me' }).status === 200;
      const { status, body } = open ? await askHelp(page, outside, help, method === 'GET' ? null : bodyOf(init) ?? {}) : { status: 401, body: null };
      return new Response(status === 204 || body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    }
    // OFFA20a: the engine says first whether this person may; then our server is asked.
    const pick = /^\/api\/admin\/menu\/items\/\d+\/photo\/pixabay$/.test(url.pathname);
    if (pick || url.pathname === '/api/admin/menu/photo-search') {
      const words = pick ? '?q=photo' : url.search;
      const may = engine.handle({ url: `/api/admin/menu/photo-search${words}` });
      const found = may.status === 200 ? await askPhotos(page, outside, pick ? `/${Number(bodyOf(init)?.photoId) || 0}` : words) : may;
      if (!pick || found.status !== 200) return new Response(JSON.stringify(found.body), { status: found.status, headers: { 'Content-Type': 'application/json' } });
      init = { method: 'POST', body: JSON.stringify(found.body) };
    }
    if (/^\/api\/phone\/licence\/(check|claim)$/.test(url.pathname)) {
      const me = engine.handle({ url: '/api/auth/me' });
      if (me.body?.roles?.[0] !== 'admin') return new Response(null, { status: me.status === 401 ? 401 : 403 });
      const claim = url.pathname.endsWith('claim');
      const { status, body } = await checkLicence(claim ? '/claim' : '', claim ? { plan: bodyOf(init)?.plan } : {});
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    }
    const sent = request ? { body: await request.clone().text() } : init;
    const { status, body } = engine.handle({ method, url: url.pathname + url.search, body: await withProof(engine, url.pathname, await sentWith(sent), new Headers(init?.headers ?? request?.headers).get('X-Manager-Pin')) });
    if (status === 200 && url.pathname === '/api/about') body.version = aboutPhone(page).version ?? null;
    if (status === 200 && url.pathname === '/api/feedback') {
      await passFeedback();
      if (method === 'POST') body.sent = engine.support.isSent(body.id);
      else return new Response(JSON.stringify(engine.handle({ url: '/api/feedback' }).body), { status, headers: { 'Content-Type': 'application/json' } });
    }
    if (method !== 'GET' && status < 300 && /\/bills?(\/|$)/.test(url.pathname)) page.setTimeout?.(passGuests, 1000);
    if (url.pathname === '/api/auth/logout') page.dispatchEvent(new Event('phone-locked'));
    // An app from the Play Store may not sell in another way than Google's: there the page shows no price.
    if (url.pathname === '/api/phone/licence' && status === 200 && aboutPhone(page).play) body.offers = [];
    if (typeof body?.file === 'string') return new Response(body.text, { status, headers: { 'Content-Type': body.type } });
    if (typeof body?.image === 'string') return new Response(toBytes(body.image), { status, headers: { 'Content-Type': body.type } });
    if (typeof body?.svg === 'string') return new Response(body.svg, { status, headers: { 'Content-Type': 'image/svg+xml' } });
    return new Response(status === 204 || body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  // OFFA16b: advance orders that come due while the app is open.
  const tick = () => engine.tick().forEach((order) => page.dispatchEvent(new CustomEvent('phone-advance', { detail: order })));
  page.setInterval?.(tick, 60000);
  page.setTimeout?.(tick, 5000);
  const daily = async () => {
    tell(null);
    const due = engine.licence.due();
    if (due) await checkLicence().catch(() => {});
    if (due) askPlay();
    if (due || engine.support.needed()) engine.support.heard(await askSupport(page, outside));
    await passFeedback();
  };
  page.setInterval?.(daily, 3600000);
  page.setTimeout?.(daily, 10000);
  page.setInterval?.(passGuests, 300000);
  page.setTimeout?.(passGuests, 15000);
  // OFFA6: a link to a report file. Android asks where it goes: WhatsApp, mail, Google Drive.
  page.document?.addEventListener('click', (e) => {
    const guide = e.target.closest?.('a[href^="/api/public/guide"]');
    if (guide) {
      e.preventDefault();
      const there = guideOutside(page, guide.getAttribute('href'));
      if (there) page.location.assign(there);
      else page.dispatchEvent(new CustomEvent('phone-says', { detail: phoneWord(page.document.documentElement.lang, 'needsInternet') }));
      return;
    }
    const link = e.target.closest?.('a[download][href^="/api/"], a[download][href^="data:text/csv"]');
    if (!link || !page.AioFiles?.sendText) return;
    e.preventDefault();
    if (link.getAttribute('href').startsWith('data:')) { page.AioFiles.sendText(link.download, 'text/csv', decodeURIComponent(link.getAttribute('href').split(',').slice(1).join(','))); return; }
    const { body } = engine.handle({ method: 'GET', url: link.getAttribute('href') });
    if (typeof body?.file === 'string') page.AioFiles.sendText(body.file, body.type, body.text);
    else page.dispatchEvent(new CustomEvent('phone-says', { detail: body?.message ?? null }));
  });
  // Android asked for the lock of the phone and it was right (OfflineActivity.confirmOwner): a new PIN may be chosen.
  page.aioOwnerConfirmed = () => { session.confirmed = true; page.dispatchEvent(new Event('phone-owner-confirmed')); };
  // Android asked for the finger (FingerOpen.kt): ok, cancel, many or failed.
  page.aioFinger = (result) => { session.finger = result === 'ok'; page.dispatchEvent(new CustomEvent('phone-finger', { detail: result })); };
  // What happened to a file or backup (ShopFiles.kt); the pages listen to it.
  page.aioFiles = (event) => page.dispatchEvent(new CustomEvent('phone-files', { detail: event }));
  // Another phone joined the kitchen screen or the network changed (KitchenBridge.kt).
  page.aioKitchen = () => page.dispatchEvent(new Event('phone-kitchen-phones'));
  // The app asks the same engine from outside the page (EngineCall.kt): pictures under /api, and the kitchen screen on a second phone.
  page.aioEngine = (id, { method, url, body }) => {
    const answer = engine.handle({ method, url, body: bodyOf({ body }) });
    if (method === 'PUT' && answer.status === 200 && url.startsWith('/api/phone/kitchen/')) page.dispatchEvent(new CustomEvent('phone-kitchen', { detail: answer.body }));
    const { svg, image, type } = answer.body ?? {};
    const shown = typeof image === 'string' ? { type, body: image, base64: true } : typeof svg === 'string' ? { type: 'image/svg+xml', body: svg } : { type: 'application/json', body: JSON.stringify(answer.body) };
    page.AioEngine.answer(id, JSON.stringify({ status: answer.status, ...shown }));
  };
  return engine;
}
