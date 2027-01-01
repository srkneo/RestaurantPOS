// OFFA20c: which bills get a link for their guest. Off until the owner switches on "feedback QR" (Store) or "QR for the bill" (Billing).
import { change, insert, one, read, save } from './store.js';
import { billing } from './shop.js';

export const feedbackOn = (db) => read(db, 'guest-feedback') === true;
const linksOn = (db) => feedbackOn(db) || billing(db).billQrOnBill;
export const feedbackSetting = (db) => ({ enabled: feedbackOn(db) });
export function saveFeedbackSetting(db, body) {
  save(db, 'guest-feedback', body.enabled === true);
  return feedbackSetting(db);
}

const newToken = () => `p${[...globalThis.crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;

// The link of a bill. A bill from before the switch gets its own when somebody asks for it.
export function linkOf(db, bill) {
  if (!linksOn(db)) return null;
  const before = one(db, 'SELECT * FROM bill_link WHERE bill_id = ?', [bill.id]);
  const feedback = feedbackOn(db) ? 1 : 0;
  if (!before) insert(db, 'bill_link', { bill_id: bill.id, token: newToken(), feedback });
  else if (feedback > before.feedback) change(db, 'bill_link', before.id, { feedback, sent: null });
  return one(db, 'SELECT * FROM bill_link WHERE bill_id = ?', [bill.id]);
}
// On every bill that a page gets, for the WhatsApp message.
export const shareToken = (db, id) => (linksOn(db) ? one(db, 'SELECT token FROM bill_link WHERE bill_id = ?', [id])?.token ?? null : null);
