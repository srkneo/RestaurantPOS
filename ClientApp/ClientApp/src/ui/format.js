// Small shared helpers for money, ids and server times.

export const formatMoney = (value) => '₹' + Number(value ?? 0).toFixed(2);

// Id that makes "place order" safe to retry. crypto.randomUUID only exists on https/localhost.
export function newClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.trunc(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// Server times are UTC; a value without a zone is read as UTC, not local time.
export function parseServerDate(value) {
  if (!value) return null;
  const text = String(value);
  const hasZone = /[zZ]$|[+-]\d\d:?\d\d$/.test(text);
  const date = new Date(hasZone ? text : text + 'Z');
  return Number.isNaN(date.getTime()) ? null : date;
}

export function minutesSince(value, now = Date.now()) {
  const date = parseServerDate(value);
  if (!date) return 0;
  return Math.max(0, Math.floor((now - date.getTime()) / 60000));
}

// KDS4: a kitchen ticket is new, then late (orange) at the owner's "Late after" minutes and very late (red) at twice that.
export const LATE_AFTER_MIN = 15;

export function kitchenStage(minutes, lateAfter = LATE_AFTER_MIN) {
  const limit = Number(lateAfter) >= 1 ? Number(lateAfter) : LATE_AFTER_MIN;
  if (minutes >= limit * 2) return 'late';
  if (minutes >= limit) return 'waiting';
  return 'new';
}

// KDS4: MM:SS since a server time, for the kitchen ticket timer (minutes keep counting past 99).
export function formatTimer(value, now = Date.now()) {
  const date = parseServerDate(value);
  const seconds = date ? Math.max(0, Math.floor((now - date.getTime()) / 1000)) : 0;
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
