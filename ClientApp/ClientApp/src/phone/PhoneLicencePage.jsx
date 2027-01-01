import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import { useToast } from '../ui/ToastContext';
import { dayText, licenceWords } from './licenceWords';
import { qrSvg } from './qr.js';
import { aboutPhone } from './online';
import PlayPay from './PlayPay.jsx';
import { usePhoneWords } from './words';

// OFFA9: Admin, Licence in the offline app. Paid with the UPI app on the same phone, then one button; the money goes straight to Vyom Solutions.
const rupees = (amount) => Number(amount).toLocaleString('en-IN');

function Pay({ offer, busy, onPaid, w }) {
  const picture = useMemo(() => (offer.link ? `data:image/svg+xml,${encodeURIComponent(qrSvg(offer.link))}` : null), [offer.link]);
  if (!offer.link) return null;
  return (
    <section className="card"><div className="card-body d-flex flex-column gap-2">
      <h2 className="h5 mb-0">{w('payStep1')}</h2>
      <a className="btn btn-lg btn-primary" href={offer.link}>{w('payOpen')}</a>
      <p className="mb-0">{w('payScan')}</p>
      <img src={picture} alt={`UPI ₹${rupees(offer.amount)}`} className="align-self-center" style={{ width: 'min(100%, 220px)' }} />
      <h2 className="h5 mb-0 mt-2">{w('payStep2')}</h2>
      <button type="button" className="btn btn-lg btn-success" disabled={busy} onClick={onPaid}>{w('payDone', { amount: rupees(offer.amount) })}</button>
    </div></section>
  );
}

export default function PhoneLicencePage() {
  const w = usePhoneWords();
  const { lang } = useI18n();
  const { showToast } = useToast();
  const [now, setNow] = useState(null);
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const load = useCallback(() => fetch('/api/phone/licence').then((res) => res.json()).then(setNow), []);
  useEffect(() => {
    load();
    window.addEventListener('phone-licence', load);
    return () => window.removeEventListener('phone-licence', load);
  }, [load]);

  const ask = async (what, body) => {
    setBusy(true);
    setProblem('');
    try {
      const res = await fetch(`/api/phone/licence/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
      const answer = await res.json().catch(() => null);
      if (!res.ok) { setProblem(answer?.message ?? w('failed')); return; }
      if (what === 'claim') { setPlan(null); showToast(w('payThanks', { date: dayText(lang, answer.paidUntil) })); }
      load();
    } catch {
      setProblem(w('failed'));
    } finally {
      setBusy(false);
    }
  };

  if (!now) return <StateMessage kind="loading" />;
  const [month, year] = ['monthly', 'yearly'].map((name) => now.offers.find((o) => o.plan === name));
  const chosen = now.offers.find((o) => o.plan === plan);
  const good = ['trial', 'active'].includes(now.state);
  const colour = now.locked ? 'alert-danger' : good ? 'alert-success' : 'alert-warning';
  // Not a word about another way to pay in an app from the Play Store.
  const fromPlay = aboutPhone(window).play === true;
  return (
    <main className="container py-3 d-flex flex-column gap-3" style={{ maxWidth: 720 }}>
      <h1 className="h3 mb-0">{w('payTitle')}</h1>
      <p className={`alert ${colour} fs-5 mb-0`} role="status">{licenceWords(w, lang, now)}</p>
      {now.waiting && <p className="mb-0">{w('payWaiting', { amount: rupees(now.waiting.amount) })}</p>}
      {now.rejected && !now.waiting && <p className="alert alert-warning mb-0">{w('payRejected')}</p>}
      {fromPlay && (now.play?.on && window.AioPlay ? <PlayPay play={now.play} w={w} lang={lang} /> : <p className="mb-0">{w('payHelp')}</p>)}
      {month && year && !now.waiting && (
        <>
          {[year, month].map((offer) => (
            <button key={offer.plan} type="button" aria-pressed={plan === offer.plan} className={`btn btn-lg ${plan === offer.plan ? 'btn-primary' : 'btn-outline-primary'}`} onClick={() => setPlan(offer.plan)}>
              {w(offer.plan === 'yearly' ? 'payYear' : 'payMonth', { amount: rupees(offer.amount) })}
              {' '}{offer.plan === 'yearly' && month.amount * 12 > year.amount && <span className="d-block small">{w('paySaves', { amount: rupees(month.amount * 12 - year.amount) })}</span>}
            </button>
          ))}
          <p className="mb-0">{w('payEarly')}</p>
          {chosen && <Pay offer={chosen} busy={busy} w={w} onPaid={() => ask('claim', { plan })} />}
        </>
      )}
      {!fromPlay && !month && !now.waiting && <p className="mb-0">{w('payNoOffer')}</p>}
      {problem && <p className="alert alert-danger mb-0" role="alert">{problem}</p>}
      <button type="button" className="btn btn-outline-secondary btn-lg" disabled={busy} onClick={() => ask('check')}>{w('payAsk')}</button>
      <p className="small text-body-secondary mb-0">{now.checkedAt && `${w('payLast', { date: dayText(lang, now.checkedAt) })} · `}{w('payPrivate')}</p>
    </main>
  );
}
