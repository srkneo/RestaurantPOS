// OFFA9 (owner, 28 Dec 2026): 30 days free, then ₹120 a month or ₹1,000 a year (the prices come from our server). The trial starts with the set-up and needs no internet. With internet
// the app asks our server once a day (install.js, online.js) and keeps the answer here. After the end there is a week more; then only new orders stop:
// open orders can still be paid, and the reports, the backup and the move to another phone always work.
import { Refusal } from './refuse.js';
import { read, save } from './store.js';
import { store } from './shop.js';

const DAY = 86400000;
const HOUR = 3600000;
const TRIAL_DAYS = 30;
const GRACE_DAYS = 7;
const SOON = { yearly: 14 };
const SOON_DAYS = 5;

const kept = (db) => read(db, 'licence') ?? {};
const trialEnd = (start) => new Date(Date.parse(start) + TRIAL_DAYS * DAY).toISOString();
const days = (ms) => Math.max(0, Math.ceil(ms / DAY));

// Somebody who sets the clock back wins no days. Our server puts it right again after a clock that was too far ahead.
const timeOf = (db, now) => Math.max(now.getTime(), Date.parse(read(db, 'licence-seen') ?? 0));
export function rememberTime(db, now) {
  if (now.getTime() > Date.parse(read(db, 'licence-seen') ?? 0) + HOUR) save(db, 'licence-seen', now.toISOString());
}

export function licence(db, now) {
  const start = read(db, 'set-up')?.at;
  const l = kept(db);
  const facts = { plan: l.plan ?? 'trial', paidUntil: l.paidUntil ?? (start ? trialEnd(start) : null), checkedAt: l.checkedAt ?? null, offers: l.offers ?? [], waiting: l.waiting ?? null, rejected: l.rejected === true, refusal: l.refusal ?? null, play: l.play ?? null };
  if (!facts.paidUntil) return { ...facts, state: 'trial', locked: false, daysLeft: TRIAL_DAYS, lockDays: null };
  const at = timeOf(db, now);
  const end = Date.parse(facts.paidUntil);
  const grace = (from) => Date.parse(from) + GRACE_DAYS * DAY;
  const stops = [['grace', end, grace(facts.paidUntil)]];
  if (l.refusal) stops.push(['refused', Date.parse(l.refusedAt), grace(l.refusedAt)]);
  if (l.checkBefore) stops.push(['check', Date.parse(l.checkBefore), grace(l.checkBefore)]);
  const over = stops.filter(([, from]) => at > from).sort((a, b) => a[2] - b[2])[0];
  const left = days(end - at);
  let state = facts.plan === 'trial' ? 'trial' : 'active';
  if (left <= (SOON[facts.plan] ?? SOON_DAYS)) state = 'ending';
  if (over) [state] = over;
  const locked = Boolean(over) && at > over[2];
  return { ...facts, state: locked ? 'ended' : state, why: over?.[0] ?? null, locked, daysLeft: left, lockDays: over ? days(over[2] - at) : null };
}

export function stopIfEnded(db, now) {
  if (licence(db, now).locked) throw new Refusal(402, { message: 'The free trial or the licence of this app has ended. The owner can pay under Admin, Licence. Open orders can still be paid.', code: 'licence-ended' });
}

// What our server hears: whose shop it is, never a bill or a guest. takeOver: the shop was brought to this phone after the last answer.
export function licenceAsk(db) {
  const setUp = read(db, 'set-up');
  if (!setUp) return null;
  const { key = null, checkedAt } = kept(db);
  const moved = read(db, 'imported')?.at;
  return { key, mobile: setUp.mobile, business: store(db).restaurantName, type: setUp.type, since: setUp.at ?? null, takeOver: Boolean(moved) && (!checkedAt || moved > checkedAt) };
}
export const licenceDue = (db, now) => read(db, 'set-up') !== null && !(now.getTime() - Date.parse(kept(db).checkedAt ?? 0) < DAY);

// status 200: the new facts. 403: no, with the reason. Anything else (no internet, a busy server): the old answer stays.
export function licenceHeard(db, { status, body }, now) {
  if (status === 200 && body?.key) {
    const { key, plan, paidUntil, checkBefore, waiting, rejected, offers, play } = body;
    save(db, 'licence', { key, plan, paidUntil, checkBefore, waiting, rejected, offers, play, checkedAt: now.toISOString() });
    save(db, 'licence-seen', body.now ?? now.toISOString());
  } else if (status === 403) {
    const before = kept(db);
    save(db, 'licence', { ...before, refusal: body?.message ?? 'Contact support.', refusedAt: before.refusedAt ?? now.toISOString(), checkedAt: now.toISOString() });
  }
}
