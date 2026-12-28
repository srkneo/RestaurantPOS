import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { Field, readErrors, send } from '../ui/forms';

// QUICK1: choose the PIN for this device. password: already typed on the sign-in page; without it the form asks for it.
export default function QuickPinForm({ password, onSaved, onSkip }) {
  const t = useT();
  const [typed, setTyped] = useState('');
  const [pin, setPin] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const res = await send('/api/auth/quick', 'PUT', { password: password ?? typed, pin });
      if (res.ok) onSaved();
      else setErrors(await readErrors(res));
    } catch {
      setErrors({ general: t('common.error') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="d-flex flex-column gap-3" onSubmit={save}>
      {password === undefined && (
        <Field id="quick-password" label={t('sec.currentPassword')} error={errors.password}>
          <input id="quick-password" type="password" autoComplete="current-password" className="form-control" required value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
      )}
      <Field id="quick-new-pin" label={t('quick.newPin')} hint={t('quick.newPinHint')} error={errors.pin}>
        <input id="quick-new-pin" type="password" inputMode="numeric" autoComplete="off" className="form-control form-control-lg" required maxLength={6} autoFocus={password !== undefined}
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
      </Field>
      {(errors.general !== undefined || (password !== undefined && errors.password)) && <p className="text-danger mb-0" role="alert">{errors.password || errors.general || t('common.error')}</p>}
      <button type="submit" className="btn btn-primary btn-lg" disabled={busy || pin.length < 4}>{t('quick.save')}</button>
      {onSkip && <button type="button" className="btn btn-link p-0" onClick={onSkip}>{t('quick.notNow')}</button>}
    </form>
  );
}
