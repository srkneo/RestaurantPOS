import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { loadAbout } from '../about/about';
import '../components/OrderHistory.css';

const FIELDS = [
  { name: 'companyName', label: 'support.companyName', required: true, max: 100 },
  { name: 'productName', label: 'support.productName', required: true, max: 60 },
  { name: 'phone', label: 'support.phone', hint: 'support.phoneHint', type: 'tel', max: 20 },
  { name: 'whatsApp', label: 'support.whatsApp', hint: 'support.whatsAppHint', type: 'tel', max: 20 },
  { name: 'email', label: 'support.email', type: 'email', max: 200 },
  { name: 'hours', label: 'support.hours', hint: 'support.hoursHint', max: 100 },
  { name: 'website', label: 'support.website', hint: 'support.websiteHint', type: 'url', max: 200 },
];

const EMPTY = Object.fromEntries(FIELDS.map((f) => [f.name, '']));
const EMPTY_PAY = { upiId: '', upiName: '', defaultGraceDays: '10' };

// The POS owner's screen: the support details every restaurant sees in the footer and on the About page, plus subscription UPI settings.
export default function PlatformSupportPage() {
  const t = useT();
  const { showToast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [payForm, setPayForm] = useState(EMPTY_PAY);
  const [loadState, setLoadState] = useState('loading');
  const [errors, setErrors] = useState({});
  const [payErrors, setPayErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [payBusy, setPayBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [res, payRes] = await Promise.all([
        fetch('/api/platform/support'),
        fetch('/api/platform/payment-settings').catch(() => null),
      ]);
      if (res.ok) {
        const data = await res.json();
        setForm(Object.fromEntries(FIELDS.map((f) => [f.name, data[f.name] ?? ''])));
        if (payRes?.ok) {
          const payData = await payRes.json();
          setPayForm({
            upiId: payData?.upiId ?? '',
            upiName: payData?.upiName ?? '',
            defaultGraceDays: String(payData?.defaultGraceDays ?? 10),
          });
        }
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
  }, [load]);

  const save = async (e) => {
    e.preventDefault();
    const missing = {};
    FIELDS.filter((f) => f.required && form[f.name].trim() === '').forEach((f) => {
      missing[f.name.toLowerCase()] = t('support.required');
    });
    setErrors(missing);
    if (Object.keys(missing).length > 0) return;

    setBusy(true);
    try {
      const body = Object.fromEntries(FIELDS.map((f) => [f.name, form[f.name].trim()]));
      const res = await send('/api/platform/support', 'PUT', body);
      if (res.ok) {
        const data = await res.json();
        setForm(Object.fromEntries(FIELDS.map((f) => [f.name, data[f.name] ?? ''])));
        loadAbout(true);
        showToast(t('support.saved'));
      } else {
        setErrors(await readErrors(res));
      }
    } catch {
      setErrors({ general: t('common.error') });
    } finally {
      setBusy(false);
    }
  };

  const savePaySettings = async (e) => {
    e.preventDefault();
    setPayErrors({});
    setPayBusy(true);
    try {
      const res = await send('/api/platform/payment-settings', 'PUT', {
        upiId: payForm.upiId.trim() || null,
        upiName: payForm.upiName.trim() || null,
        defaultGraceDays: Number(payForm.defaultGraceDays === '' ? 10 : payForm.defaultGraceDays),
      });
      if (res.ok) {
        const data = await res.json();
        setPayForm({
          upiId: data?.upiId ?? '',
          upiName: data?.upiName ?? '',
          defaultGraceDays: String(data?.defaultGraceDays ?? 10),
        });
        showToast(t('paymentSettings.saved'));
      } else {
        setPayErrors(await readErrors(res));
      }
    } catch {
      setPayErrors({ general: t('common.error') });
    } finally {
      setPayBusy(false);
    }
  };

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('support.title')}</h1>
      </div>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'ready' && (
        <div className="d-flex flex-column gap-4" style={{ maxWidth: 640 }}>
          <form className="pos-card d-flex flex-column gap-3" onSubmit={save} noValidate>
            <p className="text-body-secondary mb-0">{t('support.intro')}</p>
            {FIELDS.map((f) => (
              <Field key={f.name} id={`support-${f.name}`} label={t(f.label)} hint={f.hint ? t(f.hint) : undefined}
                error={errors[f.name.toLowerCase()]}>
                <input className="form-control" id={`support-${f.name}`} type={f.type || 'text'} maxLength={f.max}
                  value={form[f.name]} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} />
              </Field>
            ))}
            {errors.general && <p className="text-danger mb-0" role="alert">{errors.general}</p>}
            <div>
              <button type="submit" className="btn btn-primary px-4" disabled={busy}>{t('support.save')}</button>
            </div>
          </form>

          <form className="pos-card d-flex flex-column gap-3" onSubmit={savePaySettings} noValidate>
            <h2 className="h5 mb-0">{t('paymentSettings.title')}</h2>
            <p className="text-body-secondary mb-0">{t('paymentSettings.intro')}</p>
            <Field id="pay-upiId" label={t('paymentSettings.upiId')} hint={t('paymentSettings.upiIdHint')} error={payErrors.upiid}>
              <input className="form-control" id="pay-upiId" maxLength={60}
                value={payForm.upiId} onChange={(e) => setPayForm({ ...payForm, upiId: e.target.value })} />
            </Field>
            <Field id="pay-upiName" label={t('paymentSettings.upiName')} error={payErrors.upiname}>
              <input className="form-control" id="pay-upiName" maxLength={60}
                value={payForm.upiName} onChange={(e) => setPayForm({ ...payForm, upiName: e.target.value })} />
            </Field>
            <Field id="pay-defaultGraceDays" label={t('paymentSettings.defaultGraceDays')} hint={t('paymentSettings.defaultGraceHint')} error={payErrors.defaultgracedays}>
              <input className="form-control" id="pay-defaultGraceDays" type="number" min="0" max="60"
                value={payForm.defaultGraceDays} onChange={(e) => setPayForm({ ...payForm, defaultGraceDays: e.target.value })} />
            </Field>
            {payErrors.general && <p className="text-danger mb-0" role="alert">{payErrors.general}</p>}
            <div>
              <button type="submit" className="btn btn-primary px-4" disabled={payBusy}>{t('paymentSettings.save')}</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
