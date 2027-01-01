import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { Field, readErrors, send } from '../ui/forms';
import { parseServerDate } from '../ui/format';

const ADDRESS = '/api/platform/play-billing';
const NAMES = ['package', 'product', 'monthly', 'yearly'];
const rupees = (amount) => `₹${Number(amount).toLocaleString('en-IN')}`;

// OFFA9b (owner, 31 Dec 2026): payment with Google Play for the offline Android app. The owner types here what the Play Console shows, pastes the key
// of the service account once, presses Test and switches it on. The key goes only to the server and is never shown again.
export default function PlayPaymentCard() {
  const t = useT();
  const { showToast } = useToast();
  const [now, setNow] = useState(null);
  const [form, setForm] = useState(null);
  const [key, setKey] = useState('');
  const [errors, setErrors] = useState({});
  const [tested, setTested] = useState(null);
  const [busy, setBusy] = useState(false);

  const show = useCallback((setup) => {
    setNow(setup);
    setForm({ on: setup.on, package: setup.package, product: setup.product, monthly: setup.monthly, yearly: setup.yearly, monthPrice: String(setup.monthPrice), yearPrice: String(setup.yearPrice) });
  }, []);
  useEffect(() => {
    let alive = true;
    fetch(ADDRESS).then((res) => (res.ok ? res.json() : null)).then((setup) => { if (alive && setup?.package) show(setup); }).catch(() => {});
    return () => { alive = false; };
  }, [show]);
  if (!form) return null;

  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });
  const work = async (action) => {
    setBusy(true);
    try { await action(); } catch { showToast(t('common.error'), 'error'); } finally { setBusy(false); }
  };
  const save = (on = form.on) => work(async () => {
    setTested(null);
    const res = await send(ADDRESS, 'PUT', { ...form, on, monthPrice: Number(form.monthPrice) || 0, yearPrice: Number(form.yearPrice) || 0, key: key.trim() || null });
    if (!res.ok) { setErrors(await readErrors(res)); return; }
    setErrors({});
    setKey('');
    show(await res.json());
    showToast(t('playpay.saved'));
  });
  const test = () => work(async () => {
    const res = await send(`${ADDRESS}/test`, 'POST');
    if (res.ok) setTested(await res.json()); else showToast(t('common.error'), 'error');
  });
  const field = (name, input = {}) => (
    <div className="col-12 col-md-6">
      <Field id={`play-${name}`} label={t(`playpay.${name}`)} error={errors[name.toLowerCase()]}>
        <input id={`play-${name}`} className="form-control" value={form[name]} onChange={set(name)} autoComplete="off" spellCheck="false" {...input} />
      </Field>
    </div>
  );

  return (
    <details className="pos-card p-3 mb-3">
      <summary className="fw-semibold">
        {t('playpay.title')}{' '}
        <span className={`badge ${now.on ? 'bg-success' : 'bg-secondary'}`}>{t(now.on ? 'playpay.on' : 'playpay.off')}</span>
        {now.paying > 0 && <small className="text-body-secondary fw-normal ms-2">{t('playpay.paying', { count: now.paying })}</small>}
      </summary>
      <div className="mt-3 d-flex flex-column gap-3">
        <h2 className="h6 mb-0">{t('playpay.prices')}</h2>
        <div className="row g-3">
          {field('monthPrice', { inputMode: 'decimal' })}
          {field('yearPrice', { inputMode: 'decimal' })}
        </div>
        <p className="pos-hint mb-0">{t('playpay.pricesHint')}</p>
        <h2 className="h6 mb-0">{t('playpay.play')}</h2>
        <ol className="mb-0 ps-3">
          {['step1', 'step2', 'step3', 'step4'].map((step) => <li key={step}>{t(`playpay.${step}`)}</li>)}
        </ol>
        <div className="row g-3">{NAMES.map((name) => <React.Fragment key={name}>{field(name)}</React.Fragment>)}</div>
        <Field id="play-key" label={t('playpay.key')} hint={now.account ? t('playpay.keyThere', { account: now.account }) : t('playpay.keyHint')} error={errors.key}>
          <textarea id="play-key" className="form-control" rows={3} value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck="false" />
        </Field>
        {now.problem && <p className="alert alert-warning mb-0">{t('playpay.problem', { date: parseServerDate(now.problemAt)?.toLocaleString() ?? '' })} {now.problem}</p>}
        {tested && (
          <div className={`alert ${tested.ok ? 'alert-success' : 'alert-danger'} mb-0`} role="status">
            {tested.message}
            {tested.plans.length > 0 && <ul className="mb-0">{tested.plans.map((p) => <li key={p.id}>{p.id}: {t(p.active ? 'playpay.active' : 'playpay.inactive')}{p.price != null && `, ${rupees(p.price)}`}</li>)}</ul>}
          </div>
        )}
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary px-3" disabled={busy} onClick={() => save()}>{t('playpay.save')}</button>
          <button type="button" className="btn btn-outline-secondary px-3" disabled={busy || !now.account} onClick={test}>{t('playpay.test')}</button>
          <button type="button" className={`btn px-3 ${now.on ? 'btn-outline-danger' : 'btn-success'}`} disabled={busy} onClick={() => save(!now.on)}>{t(now.on ? 'playpay.switchOff' : 'playpay.switchOn')}</button>
        </div>
      </div>
    </details>
  );
}
