import React from 'react';
import { useT } from '../i18n/I18nContext';
import { parseServerDate } from '../ui/format';

// FEED1: what the page of the shop and the table of the platform owner share.
export const KINDS = ['problem', 'idea', 'other'];
export const STATES = ['new', 'work', 'done'];
export const MIN_TEXT = 5;
export const MAX_TEXT = 1000;

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export const when = (value) => {
  const date = parseServerDate(value);
  return date ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date) : '';
};

const LOOK = {
  waiting: 'bg-secondary-subtle text-secondary-emphasis',
  new: 'bg-warning-subtle text-warning-emphasis',
  work: 'bg-info-subtle text-info-emphasis',
  done: 'bg-success-subtle text-success-emphasis',
};

export function StateBadge({ status }) {
  const t = useT();
  return <span className={`badge ${LOOK[status] ?? LOOK.new}`}>{t(`feed.state.${LOOK[status] ? status : 'new'}`)}</span>;
}
