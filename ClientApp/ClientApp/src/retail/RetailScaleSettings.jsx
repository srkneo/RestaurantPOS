import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { send } from '../ui/forms';
import { SCALE_PREFIXES, prefixOf, scaleLabel, valueOf } from './retailScale';

// P6-04b (Mahesh, 15 Dec 2026): the owner's settings for the weighing scale's barcodes, on Grocery products. Hidden when
// the settings can't be read (a cashier, or the counter settings are not there).
export default function RetailScaleSettings() {
  const t = useT();
  const { showToast } = useToast();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      const res = await fetch('/api/retail/settings').catch(() => null);
      const data = res?.ok ? await res.json().catch(() => null) : null;
      if (live && data) setForm({ on: Boolean(data.scaleLabels), prefix: prefixOf(data), value: valueOf(data) });
    })();
    return () => {
      live = false;
    };
  }, []);

  if (!form) return null;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await send('/api/retail/settings', 'PUT', { scaleLabels: form.on, scalePrefix: form.prefix, scaleValue: form.value });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError((data && data.message) || t('common.error'));
        return;
      }
      setForm({ on: Boolean(data.scaleLabels), prefix: prefixOf(data), value: valueOf(data) });
      showToast(t('retail.scale.saved'));
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const example = form.value === 'price' ? scaleLabel(form.prefix, 101, 3100) : scaleLabel(form.prefix, 101, 750);

  return (
    <details className="pos-card retail-scale mb-3" data-testid="retail-scale-settings">
      <summary className="fw-semibold">{t('retail.scale.title')}</summary>
      <form className="mt-2" onSubmit={save}>
        <p className="pos-hint">{t('retail.scale.intro')}</p>
        <div className="form-check mb-2">
          <input id="retail-scale-on" type="checkbox" className="form-check-input" checked={form.on}
            onChange={(e) => setForm({ ...form, on: e.target.checked })} />
          <label htmlFor="retail-scale-on" className="form-check-label">{t('retail.scale.on')}</label>
        </div>
        <div className="row g-2">
          <div className="col-sm-4">
            <label htmlFor="retail-scale-prefix" className="form-label">{t('retail.scale.prefix')}</label>
            <select id="retail-scale-prefix" className="form-select" value={form.prefix} onChange={(e) => setForm({ ...form, prefix: e.target.value })}>
              {SCALE_PREFIXES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div className="col-sm-8">
            <label htmlFor="retail-scale-value" className="form-label">{t('retail.scale.value')}</label>
            <select id="retail-scale-value" className="form-select" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })}>
              <option value="weight">{t('retail.scale.weight')}</option>
              <option value="price">{t('retail.scale.price')}</option>
            </select>
          </div>
        </div>
        <p className="pos-hint mt-2" data-testid="retail-scale-example">
          {t('retail.scale.example', { code: example, value: t(form.value === 'price' ? 'retail.scale.examplePrice' : 'retail.scale.exampleWeight') })}
        </p>
        {form.value === 'price' && <p className="pos-hint">{t('retail.scale.priceNote')}</p>}
        {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
        <button type="submit" className="btn btn-primary px-3" disabled={busy}>{t('retail.scale.save')}</button>
      </form>
    </details>
  );
}
