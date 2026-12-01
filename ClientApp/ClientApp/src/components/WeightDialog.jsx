import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import DialogHeader from '../ui/DialogHeader';

export function measureText(amount, unit) {
  if (unit === 'kg') {
    return amount < 1 ? `${Math.round(amount * 1000)} g` : `${Number(amount.toFixed(3))} kg`;
  } else if (unit === 'litre') {
    return amount < 1 ? `${Math.round(amount * 1000)} ml` : `${Number(amount.toFixed(3))} L`;
  }
  return `${amount} ${unit}`;
}

const DEFAULT_QUICK_AMOUNTS = [250, 500, 1000];

function pickQuickAmounts(item, quickAmountsKg, quickAmountsLitre) {
  const list = item.sellUnit === 'litre' ? quickAmountsLitre : quickAmountsKg;
  if (!Array.isArray(list) || list.length === 0) return DEFAULT_QUICK_AMOUNTS;
  return [...list].sort((a, b) => a - b);
}

export default function WeightDialog({ item, quickAmountsKg, quickAmountsLitre, onCancel, onAdd }) {
  const t = useT();
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');

  if (!item) return null;

  const buttons = pickQuickAmounts(item, quickAmountsKg, quickAmountsLitre);

  const handleAdd = () => {
    const v = Number(amount);
    if (v > 0 && v <= 100) {
      onAdd(v);
    } else {
      setError(t('weight.invalid'));
    }
  };

  return (
    <div className="pos-overlay" onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}>
      <div className="pos-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-label={item.name}>
        <DialogHeader title={`${item.name} - ${t('weight.title')}`} onClose={onCancel} />
        <div className="d-flex flex-wrap gap-2">
          {buttons.map((gramsOrMl) => (
            <button
              key={gramsOrMl}
              type="button"
              className="btn btn-outline-primary btn-lg"
              onClick={() => onAdd(gramsOrMl / 1000)}
            >
              {measureText(gramsOrMl / 1000, item.sellUnit)}
            </button>
          ))}
        </div>
        <div>
          <label htmlFor="weight-amount" className="form-label">{t(`weight.amount.${item.sellUnit}`)}</label>
          <input
            id="weight-amount"
            className="form-control form-control-lg"
            type="number"
            inputMode="decimal"
            step="0.001"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
          />
          {error && <div className="text-danger" role="alert">{error}</div>}
        </div>
        <div className="d-flex gap-2">
          <button type="button" className="btn btn-primary btn-lg" onClick={handleAdd}>{t('weight.add')}</button>
          <button type="button" className="btn btn-outline-secondary btn-lg" onClick={onCancel}>{t('common.cancel')}</button>
        </div>
      </div>
    </div>
  );
}
