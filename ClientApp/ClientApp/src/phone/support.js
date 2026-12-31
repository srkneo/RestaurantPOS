// OFFA20f: who helps the owner of this phone, and what the people of the shop write to us (page Send feedback; Modules/Platform/FeedbackEndpoints.cs).
// The lines stay in the phone; with internet they go to our server and the answers come back (install.js, online.js), as on a shop PC (FeedbackSync.cs).
import { bad, Refusal } from './refuse.js';
import { change, insert, one, read, save } from './store.js';
import { store } from './shop.js';

const KINDS = ['problem', 'idea', 'other'];
const STATES = ['new', 'work', 'done'];
const PER_DAY = 50;
const DAY = 86400000;
const DETAILS = ['companyName', 'productName', 'phone', 'whatsApp', 'email', 'hours', 'website'];
const FIRST = { companyName: 'Vyom Solutions', productName: 'AllInOne POS', phone: null, whatsApp: null, email: null, hours: null, website: null };

// The support details come from our server and stay here for the time without internet.
export function about(db) {
  const { mobile = null } = read(db, 'set-up') ?? {};
  const { plan = null } = read(db, 'licence') ?? {};
  return { ...FIRST, ...read(db, 'support'), version: null, shopPc: false, phoneAlone: true, licenceCustomer: mobile && store(db).restaurantName, licencePlan: plan, deviceCode: null };
}
export function supportHeard(db, said) {
  if (typeof said?.companyName !== 'string' || !said.companyName) return;
  save(db, 'support', Object.fromEntries(DETAILS.map((k) => [k, typeof said[k] === 'string' && said[k] ? said[k] : null])));
}

const line = (f) => ({ id: f.id, kind: f.kind, text: f.text, userName: f.who, createdAt: f.at, sent: f.sent_at !== null, status: f.status, answer: f.answer, answeredAt: f.answered_at });
// The owner and the manager see all lines, everybody else the own ones.
export const feedback = (db, { role, name }) => db.all('SELECT * FROM feedback ORDER BY at DESC, id DESC LIMIT 50').filter((f) => ['admin', 'manager'].includes(role) || f.who === name).map(line);

export function writeFeedback(db, body, { role, name }, now) {
  if (!KINDS.includes(body.kind)) bad('Choose problem, idea or other.');
  const words = String(body.text ?? '').replace(/\r\n/g, '\n').trim();
  if (words.length < 5) bad('Write a few words more, so that we understand it.');
  if (words.length > 1000) bad('Keep it under 1,000 letters.');
  const code = /^[A-Za-z0-9-]{16,40}$/.test(body.clientId ?? '') ? body.clientId : bad('Try again.');
  const before = one(db, 'SELECT id FROM feedback WHERE code = ?', [code]);
  if (before) return before.id;
  if (one(db, 'SELECT COUNT(*) AS n FROM feedback WHERE at > ?', [new Date(now.getTime() - DAY).toISOString()]).n >= PER_DAY) throw new Refusal(429, { message: 'That is a lot for one day. Please call or message us instead.' });
  return insert(db, 'feedback', { code, kind: body.kind, text: words, page: body.page ?? '/', who: name, role, language: body.language ?? 'en', at: now.toISOString(), status: 'new' });
}
export const isSent = (db, id) => one(db, 'SELECT sent_at FROM feedback WHERE id = ?', [id]).sent_at !== null;

// What goes to our server: the new lines and the numbers of those without a last answer. null: nothing to do, or our server does not know this shop yet.
export function feedbackAsk(db, version) {
  const { key } = read(db, 'licence') ?? {};
  const open = db.all("SELECT * FROM feedback WHERE sent_at IS NULL OR status <> 'done' ORDER BY id DESC LIMIT 100");
  if (!key || open.length === 0) return null;
  const { mobile, type } = read(db, 'set-up');
  const items = open.filter((f) => f.sent_at === null).slice(-20).map((f) => ({
    clientId: f.code, kind: f.kind, text: f.text, page: f.page, business: store(db).restaurantName, businessType: type, userName: f.who, role: f.role, phone: mobile, version, device: 'Android', language: f.language, createdAt: f.at,
  }));
  return { key, items, open: open.filter((f) => f.sent_at !== null).map((f) => f.code) };
}
export function feedbackHeard(db, lines, now) {
  (Array.isArray(lines) ? lines : []).forEach(({ clientId, status, answer, answeredAt }) => {
    const row = one(db, 'SELECT * FROM feedback WHERE code = ?', [String(clientId)]);
    if (!row) return;
    const words = typeof answer === 'string' && answer.trim() ? answer.trim().slice(0, 1000) : null;
    change(db, 'feedback', row.id, { sent_at: row.sent_at ?? now.toISOString(), status: STATES.includes(status) ? status : row.status, answer: words, answered_at: words && answeredAt ? answeredAt : null });
  });
}
