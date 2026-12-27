import React, { useEffect, useState } from 'react';
import { loadAbout } from '../about/about';
import { useT } from '../i18n/I18nContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useToast } from '../ui/ToastContext';
import { parseServerDate } from '../ui/format';
import { readErrors, send } from '../ui/forms';

const rupees = (value) => '₹' + Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const day = (value) => parseServerDate(value)?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) ?? '';

// SELF1 (owner, 25 Dec 2026): the owner of a shop PC pays a year by UPI. The price comes from the server; the QR code has the exact
// amount in it; "I have paid" counts at once and nothing has to be typed. open: shown at once, because the licence ended or ends soon.
export default function BuyYearCard({ open = false, onStatus }) {
  const t = useT();
  const { showToast } = useToast();
  const [show, setShow] = useState(open);
  const [offer, setOffer] = useState(null);
  const [error, setError] = useState('');
  const [phone, setPhone] = useState('');
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError('');
    try {
      const res = await fetch('/api/licence/buy');
      if (res.ok) setOffer(await res.json());
      else setError((await readErrors(res)).general || t('common.error'));
    } catch {
      setError(t('common.error'));
    }
  };
  useEffect(() => {
    if (!show) return;
    load();
    Promise.resolve(loadAbout()).then((about) => setPhone(about?.phone || about?.whatsApp || '')).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  const paid = async () => {
    setAsk(false);
    setBusy(true);
    setError('');
    try {
      const res = await send('/api/licence/paid', 'POST');
      if (res.ok) {
        const status = await res.json();
        showToast(t('subPage.claimSuccess', { date: day(status.paidUntil) }));
        window.dispatchEvent(new Event('licence-changed'));
        onStatus(status);
        await load();
      } else setError((await readErrors(res)).general || t('common.error'));
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const amount = rupees(offer?.amount);
  return (
    <section className="pos-card p-3 p-md-4 d-flex flex-column gap-3" aria-labelledby="buy-title">
      <h2 className="h5 mb-0" id="buy-title">{t('buy.title')}</h2>
      {!show && (
        <>
          <p className="mb-0">{t('buy.text')}</p>
          <div><button type="button" className="btn btn-primary px-4" onClick={() => setShow(true)}>{t('buy.open')}</button></div>
        </>
      )}
      {show && !offer && !error && <p className="mb-0" role="status">{t('common.loading')}</p>}
      {offer?.waiting && <div className="alert alert-info mb-0" role="status">{t('subPage.pendingClaim', { amount: rupees(offer.waiting.amount), date: day(offer.waiting.claimedAt) })}</div>}
      {offer && !offer.waiting && (
        <>
          <p className="mb-0"><strong className="fs-4">{t('pricing.perYear', { price: amount })}</strong><span className="d-block text-body-secondary">{t('buy.days')}</span></p>
          {!offer.upiReady && <p className="mb-0">{t(phone ? 'subPage.noUpiPhone' : 'subPage.noUpi', { phone })}</p>}
          {offer.upiReady && (
            <>
              <div>
                <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(offer.qr)}`} alt={t('subPage.qrAlt', { amount })} width={220} height={220} className="border rounded bg-white p-2" />
                <p className="text-body-secondary mb-0">{t('subPage.scanHint', { amount, payee: offer.payee })}</p>
                <p className="small text-body-secondary mb-0">{offer.note}</p>
              </div>
              <div className="d-flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary px-4" disabled={busy} onClick={() => setAsk(true)}>{t('subPage.iHavePaid', { amount })}</button>
              </div>
            </>
          )}
        </>
      )}
      {error && <div className="alert alert-danger mb-0 d-flex flex-wrap gap-2 align-items-center" role="alert"><span>{error}</span><button type="button" className="btn btn-sm btn-outline-dark" onClick={load}>{t('common.retry')}</button></div>}
      <ConfirmDialog open={ask} title={t('subPage.confirmTitle', { amount, payee: offer?.payee ?? '' })} message={t('subPage.confirmHint')} confirmLabel={t('subPage.confirmYes')} onConfirm={paid} onCancel={() => setAsk(false)} />
    </section>
  );
}
