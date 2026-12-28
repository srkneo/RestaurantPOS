import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import ConfirmDialog from '../ui/ConfirmDialog';
import { parseServerDate } from '../ui/format';
import { send, readErrors } from '../ui/forms';
import { loadAbout } from '../about/about';
import BusinessTypeCard from './BusinessTypeCard';

const rupees = (value) => '₹' + Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const formatDate = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const formatServerDate = (value) => {
  const date = parseServerDate(value);
  return date ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

// LCH1b: the launch offer runs until the end of its last day (India time is the browser's time for the owner).
const launchRunning = (iso) => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return today <= iso;
};

const STATE_BADGE = {
  trial: 'bg-info-subtle text-info-emphasis',
  active: 'bg-success-subtle text-success-emphasis',
  overdue: 'bg-warning-subtle text-warning-emphasis',
  suspended: 'bg-danger-subtle text-danger-emphasis',
  none: 'bg-secondary-subtle text-secondary-emphasis',
};

export default function SubscriptionPage() {
  const t = useT();
  const { showToast } = useToast();
  const [sub, setSub] = useState(null);
  const [loadState, setLoadState] = useState('loading');
  const [plan, setPlan] = useState('monthly');
  const [payLink, setPayLink] = useState(null);
  const [about, setAbout] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/subscription');
      if (res.ok) {
        const data = await res.json();
        setSub(data);
        if (data.plan === 'yearly' || (data.plan === 'quarterly' && data.quarterly)) setPlan(data.plan);
        setLoadState('ready');
      } else {
        setLoadState('error');
      }
    } catch {
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    load();
    Promise.resolve(loadAbout()).then((data) => { if (data) setAbout(data); }).catch(() => {});
  }, [load]);

  useEffect(() => {
    if (!sub?.upiReady) {
      setPayLink(null);
      return undefined;
    }
    let alive = true;
    fetch(`/api/subscription/pay-link?plan=${plan}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (alive) setPayLink(data); })
      .catch(() => { if (alive) setPayLink(null); });
    return () => { alive = false; };
  }, [sub?.upiReady, plan]);

  const amount = sub ? sub[plan] : 0;
  const phone = about?.phone || about?.whatsApp || '';
  const payee = sub?.upiName || about?.companyName || 'Vyom Solutions';

  const submitClaim = async () => {
    setConfirmOpen(false);
    setBusy(true);
    setError(null);
    try {
      const res = await send('/api/subscription/claim', 'POST', { plan });
      if (res.ok) {
        const data = await res.json();
        showToast(t('subPage.claimSuccess', { date: formatDate(data.paidUntil) }));
        await load();
      } else {
        const errors = await readErrors(res);
        setError(errors.general || errors.plan || t('common.error'));
      }
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('subPage.title')}</h1>
      </div>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'ready' && sub && (
        <div className="d-flex flex-column gap-3" style={{ maxWidth: 680 }}>
          {(!sub.paidUntil || sub.state === 'none') ? (
            <section className="pos-card p-3">
              <p className="mb-0">{t('subPage.noSub')}</p>
            </section>
          ) : (
            <>
              <section className="pos-card p-3 d-flex flex-column gap-2">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                  <div>
                    <div className="text-body-secondary small">{t('subPage.tier')}</div>
                    <div className="fw-semibold">{sub.tier === 'shop' ? t('pricing.shopTitle') : t('pricing.fullTitle')}</div>
                  </div>
                  <span className={`badge ${STATE_BADGE[sub.state] ?? STATE_BADGE.none} fs-6`}>
                    {t(`subPage.state.${sub.state}`)}
                  </span>
                </div>
                <div className="row g-3 mt-1">
                  <div className="col-sm-4">
                    <div className="text-body-secondary small">{t('subPage.plan')}</div>
                    <div className="fw-semibold text-capitalize">{sub.plan || '-'}</div>
                  </div>
                  <div className="col-sm-4">
                    <div className="text-body-secondary small">{t('subPage.paidUntil')}</div>
                    <div className="fw-semibold">{formatDate(sub.paidUntil)}</div>
                  </div>
                  <div className="col-sm-4">
                    <div className="text-body-secondary small">{t('subPage.daysLeft')}</div>
                    <div className="fw-semibold">{sub.daysLeft !== null && sub.daysLeft !== undefined ? t('subPage.daysLeftCount', { days: sub.daysLeft }) : '-'}</div>
                  </div>
                </div>
                {sub.stopsOn && (
                  <p className="text-body-secondary mb-0 mt-1">{t('subPage.stopsOn', { date: formatDate(sub.stopsOn) })}</p>
                )}
                {sub.ownPrice && <p className="mb-0 mt-1 border-start border-3 border-success ps-2">{t('subPage.ownPrice')}</p>}
                {sub.launchOfferUntil && !sub.ownPrice && (
                  <p className="pos-launch-offer mb-0 mt-1 border-start border-3 border-success ps-2" data-testid="launch-offer">
                    {launchRunning(sub.launchOfferUntil)
                      ? t('subPage.launchOffer', { date: formatDate(sub.launchOfferUntil), monthly: rupees(sub.regularMonthly ?? sub.monthly), yearly: rupees(sub.regularYearly ?? sub.yearly) })
                      : t('subPage.launchOfferEnded', { date: formatDate(sub.launchOfferUntil) })}
                    {launchRunning(sub.launchOfferUntil) && sub.launchOfferKept === false && <>{' '}{t('subPage.launchOfferKeep')}</>}
                  </p>
                )}
              </section>

              {sub.outletType && <BusinessTypeCard outletType={sub.outletType} onChanged={load} />}

              {!sub.upiReady ? (
                <section className="pos-card p-3">
                  <p className="mb-0">{t(phone ? 'subPage.noUpiPhone' : 'subPage.noUpi', { phone })}</p>
                </section>
              ) : (
                <section className="pos-card p-3 d-flex flex-column gap-3">
                  <div>
                    <div className="form-label mb-2">{t('subPage.choosePlan')}</div>
                    <div className="d-flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={`btn ${plan === 'monthly' ? 'btn-primary' : 'btn-outline-secondary'}`}
                        onClick={() => setPlan('monthly')}
                      >
                        {t('subPage.monthlyOption', { price: rupees(sub.monthly) })}
                      </button>
                      {sub.quarterly && (
                        <button type="button" className={`btn ${plan === 'quarterly' ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => setPlan('quarterly')}>
                          {t('subPage.quarterlyOption', { price: rupees(sub.quarterly) })}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`btn ${plan === 'yearly' ? 'btn-primary' : 'btn-outline-secondary'}`}
                        onClick={() => setPlan('yearly')}
                      >
                        {t('subPage.yearlyOption', { price: rupees(sub.yearly) })}
                      </button>
                    </div>
                  </div>

                  <div className="d-flex flex-column align-items-start gap-2">
                    <img
                      src={`/api/subscription/pay-qr.svg?plan=${plan}`}
                      alt={t('subPage.qrAlt', { amount: rupees(amount) })}
                      width={220}
                      height={220}
                      className="border rounded bg-white p-2"
                    />
                    <p className="text-body-secondary mb-0">{t('subPage.scanHint', { amount: rupees(amount), payee })}</p>
                    {payLink?.note && <p className="small text-body-secondary mb-0">{payLink.note}</p>}
                  </div>

                  {sub.pendingClaim && (
                    <div className="alert alert-info mb-0" role="status">
                      {t('subPage.pendingClaim', {
                        amount: rupees(sub.pendingClaim.amount),
                        date: formatServerDate(sub.pendingClaim.claimedAt),
                      })}
                    </div>
                  )}

                  {error && <div className="alert alert-danger mb-0" role="alert">{error}</div>}

                  <div className="d-flex flex-wrap gap-2">
                    {payLink?.link && (
                      <a className="btn btn-outline-primary" href={payLink.link}>{t('subPage.payApp')}</a>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy || !!sub.pendingClaim}
                      onClick={() => setConfirmOpen(true)}
                    >
                      {t('subPage.iHavePaid', { amount: rupees(amount) })}
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirmOpen}
        title={t('subPage.confirmTitle', { amount: rupees(amount), payee })}
        message={t('subPage.confirmHint')}
        confirmLabel={t('subPage.confirmYes')}
        onConfirm={submitClaim}
        onCancel={() => setConfirmOpen(false)}
      />
    </main>
  );
}
