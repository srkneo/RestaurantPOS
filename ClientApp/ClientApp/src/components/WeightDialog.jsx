import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import DialogHeader from '../ui/DialogHeader';
import { isTyping } from './posKeys';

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

// KEY1b (Mahesh, 11 Dec): Alt+1 ... Alt+8 (or 1 ... 8 when the cursor is not in the amount box) = quick amount button
// 1 to 8; answers the button's index, or -1.
export function quickAmountIndex(e) {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return -1;
  let digit = null;
  if (e.altKey) {
    digit = /^(?:Digit|Numpad)([1-8])$/.exec(e.code ?? '')?.[1] ?? (/^[1-8]$/.test(e.key ?? '') ? e.key : null);
  } else if (!isTyping(e.target) && /^[1-8]$/.test(e.key ?? '')) {
    digit = e.key;
  }
  return digit === null ? -1 : Number(digit) - 1;
}

export default function WeightDialog({ item, quickAmountsKg, quickAmountsLitre, onCancel, onAdd }) {
  const t = useT();
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');

  // KEY1b2 (Sonar S6848): keys are read on the window, not with onKeyDown on the overlay div (like ItemOptionsDialog).
  // The hook runs before the early return; keyRef holds the handler of the current render.
  const keyRef = React.useRef(null);
  React.useEffect(() => {
    const onKey = (e) => keyRef.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  keyRef.current = null;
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

  // Esc cancels, Enter in the amount box adds it (same check as the Add button), quick amounts by number key.
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      onCancel();
      return;
    }
    if (e.key === 'Enter' && e.target?.id === 'weight-amount' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      handleAdd();
      return;
    }
    const index = quickAmountIndex(e);
    if (index < 0 || index >= buttons.length) return;
    e.preventDefault();
    onAdd(buttons[index] / 1000);
  };

  keyRef.current = onKeyDown;
  return (
    <div className="pos-overlay">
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
