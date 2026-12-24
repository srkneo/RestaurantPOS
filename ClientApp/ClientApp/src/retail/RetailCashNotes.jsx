import React from 'react';
import { useT } from '../i18n/I18nContext';
import { cashNotes } from './retailCash';

// GROCUI3 (22 Dec 2026): one tap on the amount the customer hands over fills the cash box, and the change shows at once.
export default function RetailCashNotes({ total, onPick }) {
  const t = useT();
  const amounts = cashNotes(total);
  if (amounts.length === 0) return null;
  return (
    <div className="retail-notes d-flex flex-wrap align-items-center gap-2 mt-1" role="group" aria-label={t('retail.till.cashGiven')}>
      <span className="pos-hint mb-0">{t('retail.till.cashGiven')}</span>
      {amounts.map((amount, at) => (
        <button key={amount} type="button" className="btn btn-outline-secondary px-3" aria-keyshortcuts={`Shift+${at + 1}`} onClick={() => onPick(amount)}>₹{amount}<kbd className="retail-key" aria-hidden="true">Shift+{at + 1}</kbd></button>
      ))}
    </div>
  );
}
