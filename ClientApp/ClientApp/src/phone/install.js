// OFFA2a: in the offline Android app every /api call of the pages is answered on the phone. Nothing leaves the phone, also when it has internet.
import { createEngine } from './engine.js';
import { phoneDb } from './phoneDb.js';

const LOCAL = /^\/(api|orderHub)(\/|$|\?)/;

function bodyOf(init) {
  if (typeof init?.body !== 'string' || !init.body) return undefined;
  try { return JSON.parse(init.body); } catch { return undefined; }
}

export function installPhone(page = window, bridge = page.AioDb) {
  const engine = createEngine(phoneDb(bridge), { report: (error) => page.console.error('phone engine', error) });
  const outside = page.fetch.bind(page);
  page.fetch = async (input, init) => {
    const request = typeof input === 'object' && 'method' in input ? input : null;
    const url = new URL(request?.url ?? String(input), page.location.href);
    if (url.origin !== page.location.origin || !LOCAL.test(url.pathname)) return outside(input, init);
    const sent = request ? { body: await request.clone().text() } : init;
    const { status, body } = engine.handle({ method: init?.method ?? request?.method ?? 'GET', url: url.pathname + url.search, body: bodyOf(sent) });
    return new Response(status === 204 || body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  // The app asks the same engine from outside the page (EngineCall.kt): pictures under /api, later the kitchen screen on a second phone.
  page.aioEngine = (id, { method, url, body }) => {
    const answer = engine.handle({ method, url, body: bodyOf({ body }) });
    const picture = typeof answer.body?.svg === 'string';
    page.AioEngine.answer(id, JSON.stringify({
      status: answer.status, type: picture ? 'image/svg+xml' : 'application/json', body: picture ? answer.body.svg : JSON.stringify(answer.body),
    }));
  };
  return engine;
}
