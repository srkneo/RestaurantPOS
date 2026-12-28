import React from 'react';
import { useT } from '../i18n/I18nContext';

// GUEST1b (billing gaps, spec 26): how many guests sit at a new dine-in order. Quick buttons 1 to 8 and a box for more.
// GUESTUI2 (owner, 28 Dec 2026): one row beside the table, as high as the other fields; a small laptop shows 1 to 6 and the box.
// Shown only when the owner set Settings → Ask number of guests to optional or required.
const QUICK = [1, 2, 3, 4, 5, 6, 7, 8];

// What is wrong with the typed number for this setting, as an i18n key, or null when it can be sent.
export function guestsProblem(askGuests, value) {
  const text = String(value ?? '').trim();
  if (text === '') return askGuests === 'required' ? 'guests.needed' : null;
  if (!/^\d{1,2}$/.test(text)) return 'guests.bad';
  const n = Number(text);
  return n >= 1 && n <= 99 ? null : 'guests.bad';
}

export default function GuestsField({ value, onChange, required }) {
  const t = useT();
  const text = String(value ?? '');
  return (
    <div className="pos-field-guests">
      <label htmlFor="pos-guests" className="form-label">{t(required ? 'guests.labelRequired' : 'guests.label')}</label>
      <div className="pos-guests-row" role="group" aria-label={t('guests.quick')}>
        {QUICK.map((n) => (
          <button key={n} type="button" className={`btn ${text === String(n) ? 'btn-primary' : 'btn-outline-primary'}`}
            aria-pressed={text === String(n)} aria-label={t('guests.pick', { count: n })} onClick={() => onChange(String(n))}>
            {n}
          </button>
        ))}
        <input id="pos-guests" className="form-control" placeholder="+" inputMode="numeric" maxLength={2} autoComplete="off"
          value={text} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />
      </div>
    </div>
  );
}
