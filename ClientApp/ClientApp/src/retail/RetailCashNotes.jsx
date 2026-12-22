import React from 'react';
import { useT } from '../i18n/I18nContext';
import { cashNotes } from './retailCash';

// GROCUI3 (22 Dec 2026): one tap on the amount the customer hands over fills the cash box, and the change shows at once.
export default function RetailCashNotes({ total, onPick }) {
  const t = useT();
  const amounts = cashNotes(total);
  if (amounts.length === 0) return null;
  return (
    <div className="d-flex flex-wrap align-items-center gap-2 mt-1" role="group" aria-label={t('retail.till.cashGiven')}>
      <span className="pos-hint mb-0">{t('retail.till.cashGiven')}</span>
      {amounts.map((amount) => (
        <button key={amount} type="button" className="btn btn-outline-secondary px-3" onClick={() => onPick(amount)}>₹{amount}</button>
      ))}
    </div>
  );
}
