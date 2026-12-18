import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import { send } from '../ui/forms';

// EXP1b: batches that expired or expire in the next 7 days (GET /api/stock/expiry, EXP1a), with what is left of each.
// Waste records what is left of one batch as waste. Stock bought with no expiry date never shows here.
// Nothing is shown while no batch is due.
export const EXPIRY_DAYS = 7;
const qty = (n) => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });

export function dayLabel(iso) {
  const date = new Date(`${iso}T00:00:00`);
  return Number.isNaN(date.getTime()) ? String(iso ?? '') : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function StockExpiryPanel({ reloadKey = 0, onChanged = null }) {
  const t = useT();
  const { showToast } = useToast();
  const [list, setList] = useState(null);
  const [wasting, setWasting] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/stock/expiry?days=${EXPIRY_DAYS}`);
      setList(res.ok ? await res.json() : null);
    } catch {
      setList(null);
    }
  }, []);

  useEffect(() => { load(); }, [load, reloadKey]);

  const waste = async () => {
    const line = wasting;
    setWasting(null);
    const res = await send(`/api/stock/batches/${line.batchId}/waste`, 'POST').catch(() => null);
    if (res?.ok) {
      showToast(t('stock.expiry.wasted', { item: line.item, quantity: qty(line.remaining), unit: line.unit }));
      if (onChanged) onChanged();
    } else {
      const body = res ? await res.json().catch(() => null) : null;
      showToast(body?.errors?.batch?.[0] || t('common.error'), 'error');
    }
    load();
  };

  const expired = Array.isArray(list?.expired) ? list.expired : [];
  const soon = Array.isArray(list?.expiring) ? list.expiring : [];

  const row = (line, when) => (
    <li key={line.batchId} className="d-flex flex-wrap gap-2 align-items-center py-1" data-testid="stock-expiry-line">
      <span className="fw-semibold">{line.item}</span>
      {line.batch && <span className="text-muted">{line.batch}</span>}
      <span>{dayLabel(line.expiresOn)}</span>
      <span>{when}</span>
      <span>{t('stock.expiry.left', { quantity: qty(line.remaining), unit: line.unit })}</span>
      <button type="button" className="btn btn-sm btn-outline-danger ms-auto"
        aria-label={t('stock.expiry.wasteLabel', { item: line.item, date: dayLabel(line.expiresOn) })} onClick={() => setWasting(line)}>
        {t('stock.expiry.waste')}
      </button>
    </li>
  );

  return (
    <>
      {(expired.length > 0 || soon.length > 0) && (
        <section className="pos-card p-3 mb-3" aria-label={t('stock.expiry.title')} data-testid="stock-expiry">
          {expired.length > 0 && (
            <>
              <h2 className="h6 text-danger">{t('stock.expiry.expired')}</h2>
              <ul className="list-unstyled mb-2">
                {expired.map((line) => row(line, t('stock.expiry.ago', { days: -line.daysLeft })))}
              </ul>
            </>
          )}
          {soon.length > 0 && (
            <>
              <h2 className="h6">{t('stock.expiry.soon', { days: EXPIRY_DAYS })}</h2>
              <ul className="list-unstyled mb-0">
                {soon.map((line) => row(line, line.daysLeft === 0 ? t('stock.expiry.today') : t('stock.expiry.daysLeft', { days: line.daysLeft })))}
              </ul>
            </>
          )}
        </section>
      )}
      <ConfirmDialog open={wasting !== null}
        title={wasting ? t('stock.expiry.wasteTitle', { quantity: qty(wasting.remaining), unit: wasting.unit, item: wasting.item }) : ''}
        message={t('stock.expiry.wasteText')} confirmLabel={t('stock.expiry.waste')} danger onConfirm={waste} onCancel={() => setWasting(null)} />
    </>
  );
}
