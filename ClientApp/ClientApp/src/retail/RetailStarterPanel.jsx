import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { send } from '../ui/forms';
import { priceSheetUrl, starterGroupLabel, uploadProblem } from './retailStarter';
import './retail.css';

// P6-06b (Mahesh, 15 Dec 2026): starter products and the price sheet, on Grocery products. The owner picks groups of
// common products (with Gujarati names, sample MRP, HSN and GST); they come in switched off, the owner checks the prices
// here in Excel (download, fill, upload) or one by one, and puts them on sale. Hidden for staff who can't use it.
export default function RetailStarterPanel({ onChanged }) {
  const t = useT();
  const { showToast } = useToast();
  const [groups, setGroups] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sheetError, setSheetError] = useState(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/retail/starter').catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (Array.isArray(data) && data.every((g) => typeof g?.key === 'string')) setGroups(data);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!groups) return null;

  const toggle = (key) => setPicked((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]));

  const add = async (e) => {
    e.preventDefault();
    setError('');
    if (picked.length === 0) {
      setError(t('retail.starter.pickOne'));
      return;
    }
    setBusy(true);
    try {
      const res = await send('/api/retail/starter/import', 'POST', { groups: picked });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError((data && data.message) || t('common.error'));
        return;
      }
      showToast(data.added > 0
        ? t('retail.starter.added', { count: data.added, skipped: data.skipped })
        : t('retail.starter.nothingAdded'));
      setPicked([]);
      await load();
      if (onChanged) onChanged();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const upload = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setSheetError(null);
    setBusy(true);
    try {
      const csv = await file.text();
      const res = await send('/api/retail/products/price-sheet', 'POST', { csv });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setSheetError(uploadProblem(data, t('common.error')));
        return;
      }
      showToast(t('retail.priceSheet.saved', { count: data.updated, onSale: data.onSale }));
      await load();
      if (onChanged) onChanged();
    } catch {
      setSheetError({ message: t('pos.networkError'), rows: [], more: 0 });
    } finally {
      setBusy(false);
    }
  };

  const waiting = groups.reduce((n, g) => n + g.added, 0);

  return (
    <details className="pos-card retail-starter mb-3" data-testid="retail-starter">
      <summary className="fw-semibold">{t('retail.starter.title')}</summary>
      <form className="mt-2" onSubmit={add}>
        <p className="pos-hint">{t('retail.starter.intro')}</p>
        <fieldset>
          <legend className="fs-6 fw-semibold">{t('retail.starter.groups')}</legend>
          <div className="retail-starter-groups">
            {groups.map((g) => (
              <div className="form-check" key={g.key}>
                <input id={`retail-starter-${g.key}`} type="checkbox" className="form-check-input"
                  checked={picked.includes(g.key)} onChange={() => toggle(g.key)} />
                <label htmlFor={`retail-starter-${g.key}`} className="form-check-label">
                  {starterGroupLabel(t, g)}
                  <span className="pos-hint d-block mb-0">{t('retail.starter.count', { items: g.items, added: g.added })}</span>
                </label>
              </div>
            ))}
          </div>
        </fieldset>
        {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
        <button type="submit" className="btn btn-primary px-3" disabled={busy}>{t('retail.starter.add')}</button>
      </form>

      <section className="mt-3" aria-labelledby="retail-price-sheet-title">
        <h2 id="retail-price-sheet-title" className="fs-6 fw-semibold">{t('retail.priceSheet.title')}</h2>
        <p className="pos-hint">{t('retail.priceSheet.intro')}</p>
        <div className="d-flex flex-wrap gap-2 align-items-center">
          {waiting > 0 && (
            <a className="btn btn-outline-primary btn-sm px-3" href={priceSheetUrl(true)} download>{t('retail.priceSheet.downloadWaiting')}</a>
          )}
          <a className="btn btn-outline-secondary btn-sm px-3" href={priceSheetUrl(false)} download>{t('retail.priceSheet.downloadAll')}</a>
          <label htmlFor="retail-price-sheet-file" className="btn btn-outline-secondary btn-sm px-3 mb-0">{t('retail.priceSheet.upload')}</label>
          <input id="retail-price-sheet-file" type="file" accept=".csv,text/csv" className="visually-hidden"
            disabled={busy} onChange={upload} />
        </div>
        {sheetError && (
          <div className="alert alert-danger py-2 mt-2" role="alert">
            <div>{sheetError.message}</div>
            {sheetError.rows.length > 0 && (
              <ul className="mb-0">
                {sheetError.rows.map((row) => <li key={row}>{row}</li>)}
              </ul>
            )}
            {sheetError.more > 0 && <div>{t('retail.priceSheet.more', { count: sheetError.more })}</div>}
          </div>
        )}
      </section>
    </details>
  );
}
