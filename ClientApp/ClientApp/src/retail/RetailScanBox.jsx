import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import { isLoose } from './retailBill';
import { moveMark, splitMatch, useSuggest } from './retailSuggest';

const LIST_ID = 'retail-suggest';

// GROCUI5 (22 Dec 2026): the scan box of the counter. Typing a name opens the matching products right under it: the arrow
// keys mark one, Enter or a click puts it on the bill, Escape closes the list. "2*amul" adds two. A scanned barcode works as
// before (it ends with Enter before any list opens).
export default function RetailScanBox({ inputRef, value, onChange, onPick }) {
  const t = useT();
  const found = useSuggest(value);
  const [closedFor, setClosedFor] = useState(null);
  const [mark, setMark] = useState({ text: '', at: 0 });
  const open = found !== null && closedFor !== value;
  // Names that only look like the typed one are never taken by Enter alone: the cashier marks one first.
  const first = found?.close ? -1 : 0;
  const active = open && mark.text === value ? mark.at : first;

  useEffect(() => {
    if (open) document.getElementById(`${LIST_ID}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const pick = (product) => {
    onChange('');
    onPick(product, found.quantity);
  };

  const onKeyDown = (e) => {
    if (!open || e.nativeEvent.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setMark({ text: value, at: moveMark(active, found.list.length, e.key === 'ArrowDown' ? 1 : -1) });
    else if (e.key === 'Enter' && active >= 0) pick(found.list[active]);
    else if (e.key === 'Escape') setClosedFor(value);
    else return;
    // The counter's own keys (arrows move over the bill lines) must not see this press too.
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="retail-suggest-box">
      <input
        ref={inputRef}
        className="form-control"
        role="combobox"
        aria-label={t('retail.billing.scan')}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={LIST_ID}
        aria-activedescendant={open && active >= 0 ? `${LIST_ID}-${active}` : undefined}
        placeholder={t('retail.billing.scan')}
        value={value}
        onChange={(e) => { setClosedFor(null); onChange(e.target.value); }}
        onKeyDown={onKeyDown}
        onBlur={() => setClosedFor(value)}
        onFocus={() => setClosedFor(null)}
        autoComplete="off"
      />
      {open && (
        <div className="retail-suggest" data-testid="retail-suggest">
          {found.close && <p className="retail-suggest-note mb-0" role="status">{t('retail.suggest.close')}</p>}
          <ul id={LIST_ID} role="listbox" aria-label={t('retail.billing.pick')}>
            {found.list.map((p, n) => {
              const price = p.todayPrice ?? p.sellingPrice;
              const [before, match, after] = splitMatch(p.name, found.code);
              return (
                <li
                  key={p.id}
                  id={`${LIST_ID}-${n}`}
                  role="option"
                  aria-selected={n === active}
                  aria-label={`${p.name} · ${formatMoney(price)}`}
                  className={n === active ? 'active' : undefined}
                  onMouseMove={() => { if (n !== active) setMark({ text: value, at: n }); }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(p)}
                >
                  <span className="retail-suggest-name">
                    {before}<b>{match}</b>{after}
                    {p.localName && <small>{p.localName}</small>}
                  </span>
                  <span className="retail-suggest-code">{p.shortCode ?? p.barcodes?.[0] ?? ''}</span>
                  <span className="retail-suggest-price">
                    {Number(p.mrp) > Number(price) && <s>{formatMoney(p.mrp)}</s>}
                    <strong>{formatMoney(price)}{isLoose(p.unit) ? ` / ${t(`retail.unit.${p.unit}`)}` : ''}</strong>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="retail-suggest-keys mb-0" aria-hidden="true">{t('retail.suggest.keys')}</p>
        </div>
      )}
    </div>
  );
}
