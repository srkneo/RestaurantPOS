import { useEffect, useState } from 'react';
import { useCapabilities } from '../CapabilityContext';

// ADV1b (Mahesh, 13 Dec 2026): small helpers for advance orders (booked for a later time).
export const MIN_MINUTES_AHEAD = 30;
export const MAX_DAYS_AHEAD = 60;

const pad = (n) => String(n).padStart(2, '0');

// A date as YYYY-MM-DD in this device's time (the till's clock is the outlet's).
export const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// For <input type="datetime-local">: YYYY-MM-DDTHH:mm.
export const localInput = (date) => `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

// The value of the date and time field is checked before it is sent: null when fine, else an i18n key.
export function checkWhen(value, now = new Date()) {
  if (!value) return 'advance.whenNeeded';
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return 'advance.whenNeeded';
  if (when.getTime() < now.getTime() + MIN_MINUTES_AHEAD * 60000) return 'advance.whenPast';
  if (when.getTime() > now.getTime() + MAX_DAYS_AHEAD * 86400000) return 'advance.whenFar';
  return null;
}

// The advance typed in the form: null when fine (0 or empty means no advance), else an i18n key.
export function checkAdvance(text, orderValue) {
  const value = String(text ?? '').trim();
  if (value === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 'advance.amountBad';
  if (orderValue != null && amount > orderValue) return 'advance.amountTooMuch';
  return null;
}

// Orders on the Advance tab, by the day they are due: today (and anything earlier still open), tomorrow and later.
export function groupByDay(list, now = new Date()) {
  const today = dayKey(now);
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  const tomorrow = dayKey(next);
  const groups = { today: [], tomorrow: [], later: [] };
  [...(list ?? [])]
    .sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor))
    .forEach((order) => {
      const key = dayKey(new Date(order.scheduledFor));
      if (key <= today) groups.today.push(order);
      else if (key === tomorrow) groups.tomorrow.push(order);
      else groups.later.push(order);
    });
  return groups;
}

// Orders that still count for today's chip: booked or already in the kitchen, not cancelled.
export const openToday = (list, now = new Date()) =>
  groupByDay((list ?? []).filter((o) => o.status !== 'Cancelled'), now).today.length;

// True only when the business has advance orders and the owner turned them on.
export function useAdvanceOn() {
  const { has, loading } = useCapabilities();
  // Wait for /api/me/capabilities before querying settings so outlets without advance-orders never fire a 403.
  const allowed = !loading && has('advance-orders');
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!allowed) { setOn(false); return undefined; }
    let alive = true;
    Promise.resolve()
      .then(() => fetch('/api/advance-orders/settings'))
      .then((res) => (res?.ok ? res.json() : null))
      .then((data) => { if (alive) setOn(Boolean(data?.advanceOrdersEnabled)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [allowed]);
  return on;
}
