import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { send } from '../ui/forms';
import QuickPinForm from '../components/QuickPinForm';

// QUICK1: my PIN on this device, under Change password. Only on a shop PC.
export default function QuickPinCard() {
  const t = useT();
  const { showToast } = useToast();
  const [quick, setQuick] = useState(null);

  const load = () => fetch('/api/auth/quick').then((res) => (res.ok ? res.json() : null)).then(setQuick).catch(() => setQuick(null));
  useEffect(() => { load(); }, []);

  const remove = async () => {
    const res = await send('/api/auth/quick', 'DELETE').catch(() => null);
    showToast(t(res?.ok ? 'quick.removed' : 'common.error'), res?.ok ? undefined : 'error');
    load();
  };

  if (!quick?.available || (!quick.mine && !quick.offer)) return null;
  return (
    <section className="pos-card p-3 p-md-4 d-flex flex-column gap-3 mt-3" style={{ maxWidth: 680 }}>
      <h2 className="h5 mb-0">{t('quick.title')}</h2>
      <p className="pos-hint m-0">{t(quick.mine ? 'quick.isOn' : 'quick.explain')}</p>
      {quick.mine
        ? <button type="button" className="btn btn-outline-danger align-self-start" onClick={remove}>{t('quick.remove')}</button>
        : <QuickPinForm onSaved={() => { showToast(t('quick.saved')); load(); }} />}
    </section>
  );
}
