import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import FormDialog from '../ui/FormDialog';
import { Field, readErrors, send } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import { mobileOf, publicOrigin, smsLink, whatsappLink } from './eBill';

// KHR1 (owner, 23 Dec 2026): when each customer was reminded last, for owner and manager.
export function useReminders(keeper) {
  const [reminded, setReminded] = useState({});
  useEffect(() => {
    if (!keeper) return undefined;
    let alive = true;
    fetch('/api/retail/khata/reminders').then((res) => (res.ok ? res.json() : []))
      .then((rows) => { if (alive && Array.isArray(rows)) setReminded(Object.fromEntries(rows.map((r) => [r.customerId, r.at]))); })
      .catch(() => {});
    return () => { alive = false; };
  }, [keeper]);
  return [reminded, (id, at) => setReminded((all) => ({ ...all, [id]: at }))];
}

// The message in the language of the screen. A phone outside the shop can open the link only when the POS has an address on the internet.
export function reminderText(name, { token, shop, balance, upiId }, t, origin = publicOrigin()) {
  const rows = [t('retail.khata.remind.text', { name, shop, amount: formatMoney(balance) })];
  // No token: the khata is only in this phone (offline app), nobody can open it from outside.
  if (origin && token) rows.push('', t('retail.khata.remind.link', { link: `${origin}/bill/khata/${token}` }));
  else if (upiId) rows.push('', t('retail.khata.remind.upi', { upi: upiId }));
  rows.push('', t('retail.khata.remind.thanks'));
  return rows.join('\n');
}

export default function RetailKhataRemind({ row, at, onReminded }) {
  const t = useT();
  const [state, setState] = useState('closed'); // closed | loading | ready | error
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const mobile = mobileOf(phone);
  const when = at ? parseServerDate(at)?.toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '';

  const open = async () => {
    setPhone(row.phone ?? '');
    setError('');
    setState('loading');
    try {
      const res = await fetch(`/api/retail/khata/customers/${row.id}/reminder`);
      if (!res.ok) {
        setError((await readErrors(res)).general || '');
        setState('error');
        return;
      }
      setText(reminderText(row.name, await res.json(), t));
      setState('ready');
    } catch {
      setState('error');
    }
  };

  // The message is opened by the link itself; writing down the day must not hold it up.
  const sent = () => {
    send(`/api/retail/khata/customers/${row.id}/reminded`, 'POST').then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data) onReminded(row.id, data.at); }).catch(() => {});
    setState('closed');
  };

  return (
    <>
      <button type="button" className="btn btn-outline-success btn-sm px-3 me-2" aria-label={t('retail.khata.remind.of', { name: row.name })} onClick={open}>{t('retail.khata.remind')}</button>
      <FormDialog open={state !== 'closed'} hideCancel title={t('retail.khata.remind.title', { name: row.name })} submitLabel={t('retail.khata.remind.close')}
        onCancel={() => setState('closed')} onSubmit={() => setState('closed')}>
        {state === 'loading' && <StateMessage kind="loading" />}
        {state === 'error' && <StateMessage kind="error" message={error || undefined} onRetry={open} />}
        {state === 'ready' && (
          <div className="d-flex flex-column gap-3 text-start">
            {when && <p className="mb-0">{t('retail.khata.remind.last', { day: when })}</p>}
            <Field id={`khata-remind-phone-${row.id}`} label={t('retail.khata.phone')} error={phone.trim() && !mobile ? t('retail.ebill.phoneBad') : ''}>
              <input id={`khata-remind-phone-${row.id}`} className="form-control" type="tel" inputMode="tel" maxLength={16} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field id={`khata-remind-text-${row.id}`} label={t('retail.khata.remind.message')} hint={t('retail.khata.remind.hint')}>
              <textarea id={`khata-remind-text-${row.id}`} className="form-control" rows={8} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <div className="d-flex flex-wrap gap-2">
              {mobile ? (
                <>
                  <a className="btn btn-success px-3" href={whatsappLink(mobile, text)} target="_blank" rel="noopener noreferrer" onClick={sent}>{t('retail.ebill.whatsapp')}</a>
                  <a className="btn btn-outline-secondary px-3" href={smsLink(mobile, text)} onClick={sent}>{t('retail.ebill.sms')}</a>
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-success px-3" disabled>{t('retail.ebill.whatsapp')}</button>
                  <button type="button" className="btn btn-outline-secondary px-3" disabled>{t('retail.ebill.sms')}</button>
                </>
              )}
            </div>
          </div>
        )}
      </FormDialog>
    </>
  );
}
