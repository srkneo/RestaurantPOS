import React, { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { billLink, billText, mobileOf, smsLink, whatsappLink } from './eBill';

// P6-03b (Mahesh, 15 Dec 2026): under the paid bill, the cashier types the customer's mobile number and sends the bill
// from the counter's WhatsApp or phone. The number is not saved; a khata customer's number is filled in.
export default function RetailEBill({ bill, store, phone }) {
  const t = useT();
  const [typed, setTyped] = useState(phone ?? '');
  const mobile = mobileOf(typed);
  const showProblem = typed.trim() !== '' && !mobile;
  const [token, setToken] = useState(null);
  const id = bill?.id;
  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    fetch(`/api/retail/sales/${id}/link`).then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (alive) setToken(data?.token ?? null); })
      // Without the internet the message has the items in it.
      .catch(() => {});
    return () => { alive = false; };
  }, [id]);
  // GROCUI7: Enter after the number opens WhatsApp, like a press on the button.
  const sendRef = useRef(null);
  const text = mobile ? billText(bill, store, t, billLink(token)) : '';

  return (
    <div className="retail-ebill d-flex flex-wrap align-items-end gap-2 mb-2" data-testid="retail-ebill">
      <div>
        <label htmlFor="retail-ebill-phone" className="form-label mb-1">{t('retail.ebill.phone')}</label><kbd className="retail-key" aria-hidden="true">Shift+F9</kbd>
        <input id="retail-ebill-phone" className="form-control" type="tel" inputMode="tel" autoComplete="off" maxLength={16}
          value={typed} onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); sendRef.current?.click(); } }} aria-describedby="retail-ebill-hint" />
      </div>
      {mobile ? (
        <>
          <a ref={sendRef} className="btn btn-success px-3" href={whatsappLink(mobile, text)} target="_blank" rel="noopener noreferrer">{t('retail.ebill.whatsapp')}<kbd className="retail-key" aria-hidden="true">Enter</kbd></a>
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
