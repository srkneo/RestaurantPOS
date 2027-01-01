// OFFA19b: the days of a grocery report (RetailReports.RangeAsync): from and to are business days, start and end the moments between them.
import { bad } from '../refuse.js';
import { businessDate, counterSettings, isDate } from '../shop.js';

const DAY = 86400000;
const MOST = 92;
export function range(db, { from, to }, now) {
  const day = (value) => (isDate(value.trim()) ? value.trim() : bad('Use dates like 2026-12-15.'));
  const first = from?.trim() ? day(from) : businessDate(db, now);
  const last = to?.trim() ? day(to) : first;
  if (last < first) bad('The end date is before the start date.');
  const days = Math.round((Date.parse(last) - Date.parse(first)) / DAY) + 1;
  if (days > MOST) bad(`Pick at most ${MOST} days.`);
  const startOf = (date, add) => new Date(Date.parse(date) + add * DAY + (counterSettings(db).businessDayStartHour - 5.5) * 3600000).toISOString();
  return { from: first, to: last, start: startOf(first, 0), end: startOf(last, 1), days: Array.from({ length: days }, (_, i) => new Date(Date.parse(first) + i * DAY).toISOString().slice(0, 10)) };
}
export const cell = (value) => { const s = String(value ?? ''); return /[,"\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
