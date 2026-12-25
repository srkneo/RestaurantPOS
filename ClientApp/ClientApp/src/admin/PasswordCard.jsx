import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { Field, readErrors, send } from '../ui/forms';

// Change my own password (Security page of the owner and managers, and the Password page of every other person).
export default function PasswordCard() {
  const t = useT();
  const { showToast } = useToast();
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [pwErrors, setPwErrors] = useState({});
  const [pwBusy, setPwBusy] = useState(false);
  return (
    <section className="pos-card p-3 p-md-4 d-flex flex-column gap-3" style={{ maxWidth: 680 }}>
      <h2 className="h5 mb-0">{t('sec.passwordTitle')}</h2>
      <Field id="pw-current" label={t('sec.currentPassword')} error={pwErrors.currentpassword} autoComplete="current-password">
        <input id="pw-current" className="form-control" style={{ maxWidth: 220 }} type="password" autoComplete="current-password"
          value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
      </Field>
      <Field id="pw-new" label={t('sec.newPassword')} error={pwErrors.newpassword} autoComplete="new-password">
        <input id="pw-new" className="form-control" style={{ maxWidth: 220 }} type="password" autoComplete="new-password"
          value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
      </Field>
      <Field id="pw-again" label={t('sec.confirmPassword')} error={pwErrors.again} autoComplete="new-password">
        <input id="pw-again" className="form-control" style={{ maxWidth: 220 }} type="password" autoComplete="new-password"
          value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} />
      </Field>
      <button type="button" className="btn btn-primary align-self-start" disabled={pwBusy} onClick={async () => {
        if (pw.next !== pw.again) {
          setPwErrors({ again: t('sec.passwordMismatch') });
          return;
        }
        setPwBusy(true);
        try {
          const res = await send('/api/auth/password', 'POST', { currentPassword: pw.current, newPassword: pw.next });
          if (res.ok) {
            setPw({ current: '', next: '', again: '' });
            setPwErrors({});
            showToast(t('sec.passwordChanged'));
          } else {
            setPwErrors(await readErrors(res));
          }
        } finally {
          setPwBusy(false);
        }
      }}>{t('sec.changePassword')}</button>
    </section>
  );
}
