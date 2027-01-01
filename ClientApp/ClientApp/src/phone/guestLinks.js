// OFFA20c: the bill on the phone of the guest (vyompos.in/bill/...) and the stars that a guest gives for it (Modules/Billing/GuestFeedback.cs, PublicBill.cs).
// Off until the owner switches one of them on. From then on each new bill has a number made by chance. Only such a bill goes to our server, without the
// mobile number and address of the guest (install.js sends it, PhoneBills.cs keeps it 180 days); the stars come back and stay here.
import { missing } from './refuse.js';
import { change, insert, one, read, save } from './store.js';
import { billing, printSettings } from './shop.js';
import { billDto, billOf } from './bills.js';
import { feedbackOn, linkOf } from './billLinks.js';

export const SITE = 'https://vyompos.in';
export const KEEP_DAYS = 180;
const AT_ONCE = 20;
const HOUR = 3600000;

const live = (db, id, on) => { const bill = billOf(db, id); return on && bill.status !== 'Void' ? linkOf(db, bill).token : null; };
export const feedbackLink = (db, id) => ({ token: feedbackOn(db) ? linkOf(db, billOf(db, id)).token : missing() });
export const guestAddresses = (db, id) => {
  const [feedback, bill] = [live(db, id, feedbackOn(db)), live(db, id, billing(db).billQrOnBill)];
  return { feedback: feedback && `${SITE}/feedback/${feedback}`, billLink: bill && `${SITE}/bill/${bill}` };
};
export const guestQr = (db, id, what, draw) => ({ svg: draw(guestAddresses(db, id)[what] ?? missing()) });

// The page Feedback and its file.
const RATED = 'SELECT r.id, r.stars, r.comment, r.at, b.number, b.date FROM rating r JOIN bill b ON b.id = r.bill_id';
// One decimal; exactly in the middle goes to the even one, like on the server.
export function averageOf(stars) {
  if (stars.length === 0) return null;
  const sum = stars.reduce((all, s) => all + s, 0) * 10;
  const [whole, rest] = [Math.floor(sum / stars.length), (sum % stars.length) * 2];
  return (whole + (rest > stars.length || (rest === stars.length && whole % 2 === 1) ? 1 : 0)) / 10;
}
export function ratings(db) {
  const all = db.all(`${RATED} ORDER BY r.id DESC`);
  return {
    count: all.length, average: averageOf(all.map((r) => r.stars)),
    items: all.slice(0, 200).map((r) => ({ id: r.id, invoiceNumber: r.number, rating: r.stars, comment: r.comment, createdAt: r.at })),
  };
}
const cell = (words) => { const safe = /^[=+\-@]/.test(words ?? '') ? `'${words}` : words ?? ''; return /[,"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; };
export function ratingsCsv(db) {
  const rows = db.all(`${RATED} ORDER BY r.id`).map((r) => [r.at.slice(0, 16).replace('T', ' '), cell(r.number), r.stars, cell(r.comment)].join(','));
  return { file: 'guest-feedback.csv', type: 'text/csv', text: `\ufeff${['Date (UTC),Bill,Stars,Comment', ...rows].map((r) => `${r}\r\n`).join('')}` };
}
// For the day report and the sales report: the stars for the bills of these days.
export function ratingsBetween(db, from, to) {
  const stars = db.all("SELECT r.stars FROM rating r JOIN bill b ON b.id = r.bill_id WHERE b.date >= ? AND b.date <= ? AND b.status <> 'Void'", [from, to]).map((r) => r.stars);
  return { feedbackCount: stars.length, feedbackAverage: averageOf(stars) };
}

// ---- For install.js. What our server has to know: new bills, and those that were paid, changed or voided since. null: nothing to do.
const NOW = "b.version || ':' || (SELECT COUNT(*) FROM credit_note c WHERE c.bill_id = b.id)";
export function billsToSend(db, now) {
  const { key } = read(db, 'licence') ?? {};
  if (!key) return null;
  const rows = db.all(`SELECT l.id, l.token, l.feedback, l.bill_id, ${NOW} AS state FROM bill_link l JOIN bill b ON b.id = l.bill_id WHERE b.issued_at > ? AND (l.sent IS NULL OR l.sent <> ${NOW}) ORDER BY l.id DESC LIMIT ?`,
    [new Date(now.getTime() - KEEP_DAYS * 24 * HOUR).toISOString(), AT_ONCE]);
  if (rows.length === 0) return null;
  const { paperWidth, printLanguage } = printSettings(db);
  return rows.map((r) => ({
    id: r.id, state: r.state,
    body: { key, token: r.token, feedback: r.feedback === 1, paperWidth, printLanguage, bill: { ...billDto(db, billOf(db, r.bill_id)), customerPhone: null, deliveryAddress: null, shareToken: null, voidReason: null, voidApprovedBy: null, dueCustomerId: null } },
  }));
}
export const billSent = (db, { id, state }) => change(db, 'bill_link', id, { sent: state });

// The stars since the last time. A guest often scans at the table: soon after a bill every few minutes, else once an hour.
export function ratingsAsk(db, now) {
  const { key } = read(db, 'licence') ?? {};
  const last = one(db, 'SELECT b.issued_at AS at FROM bill_link l JOIN bill b ON b.id = l.bill_id WHERE l.feedback = 1 AND l.sent IS NOT NULL ORDER BY l.id DESC LIMIT 1');
  if (!key || !last) return null;
  const { after = null, asked = 0 } = read(db, 'ratings-asked') ?? {};
  const [age, wait] = [now.getTime() - Date.parse(last.at), now.getTime() - asked];
  return age < 3 * HOUR || (age < KEEP_DAYS * 24 * HOUR && (wait >= HOUR || wait < 0)) ? { key, after } : null;
}
// Gives the new ones with 1 or 2 stars, so that somebody can look after the guest at once.
export function ratingsHeard(db, list, now) {
  let { after = null } = read(db, 'ratings-asked') ?? {};
  const low = [];
  (Array.isArray(list) ? list : []).forEach((said) => {
    const link = one(db, 'SELECT bill_id FROM bill_link WHERE token = ?', [String(said?.token)]);
    const at = Date.parse(said?.ratedAt);
    if (!link || ![1, 2, 3, 4, 5].includes(said.rating) || Number.isNaN(at)) return;
    if (after === null || Date.parse(after) < at) after = said.ratedAt;
    if (one(db, 'SELECT id FROM rating WHERE bill_id = ?', [link.bill_id])) return;
    const words = typeof said.comment === 'string' && said.comment.trim() ? said.comment.trim().slice(0, 500) : null;
    insert(db, 'rating', { bill_id: link.bill_id, stars: said.rating, comment: words, at: new Date(at).toISOString() });
    const bill = billOf(db, link.bill_id);
    if (said.rating <= 2) low.push({ rating: said.rating, label: bill.label, number: bill.number });
  });
  save(db, 'ratings-asked', { after, asked: now.getTime() });
  return low;
}
