import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useAuth } from '../AuthContext';
import FormDialog from './FormDialog';
import { Field } from './forms';
import { formatMoney } from './format';

const KEEPERS = ['admin', 'manager'];

// PAYFIX1 (owner, 24 Dec 2026): "Change to UPI" beside a cash payment (or the other way round). A cashier needs the manager PIN.
// save(pin) sends it and answers the message to show, or nothing when it worked.
export default function PaymentFix({ amount, to, save }) {
  const t = useT();
  const auth = useAuth();
  const keeper = (auth?.user?.roles ?? []).some((r) => KEEPERS.includes(r));
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const names = { Cash: t('bill.method.Cash'), Upi: t('bill.method.Upi') };
  const from = to === 'Upi' ? 'Cash' : 'Upi';
  const label = t('payFix.button', { to: names[to] });

  const submit = async () => {
    if (!keeper && !/^\d{4,6}$/.test(pin.trim())) return setError(t('approval.pinRequired'));
    setBusy(true);
    setError('');
    try {
      const problem = await save(keeper ? null : pin.trim());
      return problem ? setError(problem) : setOpen(false);
    } catch {
      return setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn btn-link btn-sm p-0 ms-2 d-print-none" onClick={() => { setPin(''); setError(''); setOpen(true); }}>{label}</button>
      <FormDialog open={open} title={label} submitLabel={label} busy={busy} error={error || null} onCancel={() => setOpen(false)} onSubmit={submit}>
        <p>{t('payFix.text', { amount: formatMoney(amount), from: names[from], to: names[to] })}</p>
        {!keeper && (
          <Field id="pay-fix-pin" label={t('approval.pin')}>
            <input id="pay-fix-pin" type="text" inputMode="numeric" autoComplete="off" maxLength={6} className="form-control" style={{ WebkitTextSecurity: 'disc' }}
              data-lpignore="true" data-1p-ignore="true" value={pin} onChange={(e) => setPin(e.target.value)} />
          </Field>
        )}
      </FormDialog>
    </>
  );
}
