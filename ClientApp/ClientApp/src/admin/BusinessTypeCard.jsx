import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useAuth } from '../AuthContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import { send, readErrors } from '../ui/forms';
import BusinessTypePicker from '../components/BusinessTypePicker';
import { outletTypeName } from './outletTypeName';

const rupees = (value) => '₹' + Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

// SIGN2b (Mahesh, 19 Dec 2026): the owner sees the type of business on the Subscription page and can change it. The features
// change at once; the price of the new type applies from the next payment. A manager sees only the name.
export default function BusinessTypeCard({ outletType, onChanged }) {
  const t = useT();
  const { showToast } = useToast();
  const auth = useAuth();
  const [types, setTypes] = useState([]);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const owner = (auth?.user?.roles ?? []).includes('admin');

  useEffect(() => {
    let alive = true;
    fetch('/api/signup/plans')
      .then((res) => (res?.ok ? res.json() : null))
      .then((data) => { if (alive && Array.isArray(data?.types)) setTypes(data.types); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!outletType) return null;
  const nameOf = (key) => outletTypeName(t, key, types.find((x) => x.key === key)?.name ?? t('businessType.custom'));
  const chosen = types.find((x) => x.key === picked) ?? null;

  const change = async () => {
    setAsking(false);
    setBusy(true);
    setError('');
    try {
      const res = await send('/api/subscription/type', 'POST', { outletType: picked });
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.outlettype || errors.general || t('common.error'));
        return;
      }
      showToast(t('businessType.changed', { name: nameOf(picked) }));
      setOpen(false);
      setPicked('');
      await onChanged?.();
      await auth?.refresh?.();
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="pos-card p-3 d-flex flex-column gap-2" aria-labelledby="business-type-title">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div>
          <div className="text-body-secondary small" id="business-type-title">{t('businessType.title')}</div>
          <div className="fw-semibold" data-testid="business-type">{nameOf(outletType)}</div>
        </div>
        {owner && types.length > 0 && !open && (
          <button type="button" className="btn btn-outline-secondary" onClick={() => { setOpen(true); setPicked(''); setError(''); }}>{t('businessType.change')}</button>
        )}
      </div>
      {open && (
        <>
          <BusinessTypePicker types={types.filter((x) => x.key !== outletType)} value={picked} onPick={setPicked} labelledBy="business-type-title" />
          {error && <p className="text-danger mb-0" role="alert">{error}</p>}
          <div className="d-flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={!chosen || busy} onClick={() => setAsking(true)}>{t('businessType.change')}</button>
            <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={() => setOpen(false)}>{t('common.cancel')}</button>
          </div>
        </>
      )}
      <ConfirmDialog
        open={asking}
        title={t('businessType.askTitle', { name: nameOf(picked) })}
        message={t('businessType.askText', { name: nameOf(picked), monthly: rupees(chosen?.monthly) })}
        confirmLabel={t('businessType.askYes')}
        onConfirm={change}
        onCancel={() => setAsking(false)}
      />
    </section>
  );
}
