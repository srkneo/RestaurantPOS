import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { billText, mobileOf, smsLink, whatsappLink } from './eBill';

// P6-03b (Mahesh, 15 Dec 2026): under the paid bill, the cashier types the customer's mobile number and sends the bill
// from the counter's WhatsApp or phone. The number is not saved; a khata customer's number is filled in.
export default function RetailEBill({ bill, store, phone }) {
  const t = useT();
  const [typed, setTyped] = useState(phone ?? '');
  const mobile = mobileOf(typed);
  const showProblem = typed.trim() !== '' && !mobile;
  const text = mobile ? billText(bill, store, t) : '';

  return (
    <div className="retail-ebill d-flex flex-wrap align-items-end gap-2 mb-2" data-testid="retail-ebill">
      <div>
        <label htmlFor="retail-ebill-phone" className="form-label mb-1">{t('retail.ebill.phone')}</label>
        <input id="retail-ebill-phone" className="form-control" type="tel" inputMode="tel" autoComplete="off" maxLength={16}
          value={typed} onChange={(e) => setTyped(e.target.value)} aria-describedby="retail-ebill-hint" />
      </div>
      {mobile ? (
        <>
          <a className="btn btn-success px-3" href={whatsappLink(mobile, text)} target="_blank" rel="noopener noreferrer">{t('retail.ebill.whatsapp')}</a>
          <a className="btn btn-outline-secondary px-3" href={smsLink(mobile, text)}>{t('retail.ebill.sms')}</a>
        </>
      ) : (
        <>
          <button type="button" className="btn btn-success px-3" disabled>{t('retail.ebill.whatsapp')}</button>
          <button type="button" className="btn btn-outline-secondary px-3" disabled>{t('retail.ebill.sms')}</button>
        </>
      )}
      <p id="retail-ebill-hint" className={`w-100 mb-0 ${showProblem ? 'text-danger' : 'pos-hint'}`} role={showProblem ? 'alert' : undefined}>
        {t(showProblem ? 'retail.ebill.phoneBad' : 'retail.ebill.hint')}
      </p>
    </div>
  );
}
