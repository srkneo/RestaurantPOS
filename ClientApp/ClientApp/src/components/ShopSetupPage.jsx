import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { LanguageSwitch, useT } from '../i18n/I18nContext';
import { readErrors, send, Field } from '../ui/forms';
import StateMessage from '../ui/StateMessage';

const EMPTY = { restaurantName: '', outletType: '', ownerName: '', ownerEmail: '', ownerPhone: '', ownerPassword: '' };

// WIN2a (22 Dec 2026): the first start on a Windows shop PC. The installer asks nothing, so this page asks the few things only
// the owner knows. It exists only until there is an owner, and only on that PC itself; anywhere else it goes to sign in.
export default function ShopSetupPage() {
  const t = useT();
  const { login } = useAuth();
  const navigate = useNavigate();
  const [types, setTypes] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/setup')
      .then(async (res) => {
        if (!alive) return;
        if (!res.ok) {
          navigate('/login', { replace: true });
          return;
        }
        const list = (await res.json()).types ?? [];
        if (!alive) return;
        setTypes(list);
        // One type only (the Grocery edition): nothing to choose.
        setForm((f) => ({ ...f, outletType: list.length === 1 ? list[0] : '' }));
      })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [navigate]);

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (form.ownerPhone.replace(/\D/g, '').length < 10) {
      setErrors({ ownerphone: t('shopSetup.phoneRequired') });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await send('/api/setup', 'POST', form);
      if (!res.ok) {
        setErrors(await readErrors(res));
        return;
      }
      const { trial } = (await res.json().catch(() => null)) ?? {};
      const signedIn = await login(form.ownerEmail.trim(), form.ownerPassword);
      // No internet at this moment: the page Licence has the button for the trial.
      const next = trial === false ? '/admin/licence' : '/admin/setup';
      navigate(signedIn === true ? next : '/login', { replace: true });
    } catch {
      setErrors({ general: '' });
    } finally {
      setBusy(false);
    }
  };

  if (failed) return <main className="pos-login"><StateMessage kind="error" onRetry={() => window.location.reload()} /></main>;
  if (!types) return <main className="pos-login"><StateMessage kind="loading" /></main>;
  return (
    <main className="pos-login">
      <form className="pos-login-card pos-two-cols" onSubmit={submit} noValidate>
        <div className="d-flex justify-content-between align-items-center gap-2">
          <span className="pos-brand">{t('app.name')}</span>
          <LanguageSwitch />
        </div>
        <h1>{t('shopSetup.title')}</h1>
        <p className="pos-hint mb-0">{t('shopSetup.hint')}</p>
        <div className="pos-col">
        <Field id="shop-name" label={t('signup.restaurantName')} error={errors.restaurantname}>
          <input id="shop-name" className="form-control" maxLength={200} autoFocus required value={form.restaurantName} onChange={set('restaurantName')} />
        </Field>
        {types.length > 1 && (
          <Field id="shop-type" label={t('shopSetup.type')} error={errors.outlettype}>
            <select id="shop-type" className="form-select" required value={form.outletType} onChange={set('outletType')}>
              <option value="" disabled>-</option>
              {types.map((key) => <option key={key} value={key}>{t(`outletTypes.${key}`)}</option>)}
            </select>
          </Field>
        )}
        <Field id="shop-owner" label={t('signup.ownerName')} error={errors.ownername}>
          <input id="shop-owner" className="form-control" maxLength={100} autoComplete="name" required value={form.ownerName} onChange={set('ownerName')} />
        </Field>
        </div>
        <div className="pos-col">
        <Field id="shop-email" label={t('signup.ownerEmail')} error={errors.owneremail}>
          <input id="shop-email" type="email" className="form-control" autoComplete="username" required value={form.ownerEmail} onChange={set('ownerEmail')} />
        </Field>
        {/* SELF1: with the mobile number the 30-day free trial starts by itself; no key has to be typed. */}
        <Field id="shop-phone" label={t('signup.ownerPhone')} hint={t('trial.setupHint')} error={errors.ownerphone}>
          <input id="shop-phone" type="tel" inputMode="tel" className="form-control" autoComplete="tel" maxLength={20} required value={form.ownerPhone} onChange={set('ownerPhone')} />
        </Field>
        <Field id="shop-password" label={t('signup.ownerPassword')} hint={t('signup.passwordHint')} error={errors.ownerpassword}>
          <input id="shop-password" type="password" className="form-control" autoComplete="new-password" required value={form.ownerPassword} onChange={set('ownerPassword')} />
        </Field>
        <p className="small mb-0">{t('shopSetup.password')}</p>
        </div>
        {errors.general !== undefined && <p className="text-danger mb-0" role="alert">{errors.general || t('common.error')}</p>}
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? t('signup.creating') : t('shopSetup.submit')}</button>
      </form>
    </main>
  );
}
