import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import { addToSheet, barRuns, ean13Bars, MAX_LABELS, SIZES, sheetLabels } from './retailLabels';
import './retailLabels.css';

// RTL10 (Mahesh, 15 Dec 2026): shelf price labels. The owner or manager finds products, says how many labels each needs,
// picks a size and prints them on plain or sticker paper. Prices come from the product master, so after a price or MRP
// change the shelf can be relabelled in a minute.

function Barcode({ code }) {
  const bars = ean13Bars(code);
  if (!bars) return null;
  return (
    <svg className="retail-label-bars" viewBox="0 0 103 34" role="img" aria-label={`Barcode ${code}`} preserveAspectRatio="none">
      {barRuns(bars).map(([x, width]) => {
        // Guard bars (start, middle, end) run a little longer, as on a pack.
        const guard = x < 3 || (x >= 45 && x < 50) || x >= 92;
        return <rect key={x} x={x + 4} y={0} width={width} height={guard ? 28 : 24} />;
      })}
      <text x={51.5} y={33} textAnchor="middle" fontSize={7}>{code}</text>
    </svg>
  );
}

export function ShelfLabel({ label, t }) {
  return (
    <div className="retail-label" data-testid="retail-label">
      <div className="retail-label-name">{label.name}</div>
      {label.localName && <div className="retail-label-local">{label.localName}</div>}
      <div className="retail-label-price">
        {formatMoney(label.price)}
        {label.perUnit && <span className="retail-label-unit">{t('retail.labels.per', { unit: label.perUnit })}</span>}
      </div>
      <div className="retail-label-mrp">
        {label.saving > 0 ? <s>{t('retail.labels.mrp', { amount: formatMoney(label.mrp) })}</s> : t('retail.labels.mrp', { amount: formatMoney(label.mrp) })}
        {label.saving > 0 && <strong className="retail-label-save">{t('retail.labels.save', { amount: formatMoney(label.saving) })}</strong>}
      </div>
      {label.barcode ? <Barcode code={label.barcode} /> : label.code && <div className="retail-label-code">{label.code}</div>}
    </div>
  );
}

export default function RetailLabelsPage() {
  const t = useT();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [searchError, setSearchError] = useState('');
  const [sheet, setSheet] = useState([]);
  const [size, setSize] = useState('small');

  const search = async (e) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearchError('');
    try {
      const res = await fetch(`/api/retail/products?q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error();
      const list = await res.json();
      setFound(Array.isArray(list) ? list : (list.items ?? []));
    } catch {
      setFound(null);
      setSearchError(t('common.error'));
    }
  };

  const setCopies = (id, copies) => setSheet((rows) => rows.map((row) => (row.product.id === id ? { ...row, copies } : row)));
  const remove = (id) => setSheet((rows) => rows.filter((row) => row.product.id !== id));

  const result = sheetLabels(sheet);
  const problem = sheet.length > 0 && result.error
    ? t(result.error, { name: result.name ?? '', max: MAX_LABELS })
    : '';

  const print = () => {
    document.body.classList.add('retail-label-printing');
    try {
      window.print();
    } finally {
      document.body.classList.remove('retail-label-printing');
    }
  };

  return (
    <main className="pos-page">
      <div className="pos-page-head"><h1>{t('retail.labels.title')}</h1></div>
      <p className="pos-hint">{t('retail.labels.hint')}</p>

      <form className="d-flex flex-wrap align-items-end gap-2 mb-3" onSubmit={search}>
        <div className="flex-grow-1">
          <label htmlFor="retail-labels-search" className="form-label">{t('retail.labels.search')}</label>
          <input id="retail-labels-search" className="form-control" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-outline-primary">{t('retail.labels.find')}</button>
      </form>
      {searchError && <p role="alert" className="text-danger">{searchError}</p>}
      {found && found.length === 0 && <p className="text-muted">{t('retail.labels.noneFound')}</p>}
      {found && found.length > 0 && (
        <ul className="list-group mb-3">
          {found.map((p) => (
            <li key={p.id} className="list-group-item d-flex align-items-center gap-2">
              <span className="flex-grow-1">{p.name} <span className="text-muted">{formatMoney(p.sellingPrice)}</span></span>
              <button type="button" className="btn btn-sm btn-outline-secondary" aria-label={t('retail.labels.addOne', { name: p.name })}
                onClick={() => setSheet((rows) => addToSheet(rows, p))}>{t('retail.labels.add')}</button>
            </li>
          ))}
        </ul>
      )}

      <h2 className="h5">{t('retail.labels.sheet')}</h2>
      {sheet.length === 0 ? <p className="text-muted">{t('retail.labels.empty')}</p> : (
        <table className="table table-sm">
          <thead><tr><th scope="col">{t('retail.labels.product')}</th><th scope="col">{t('retail.labels.copies')}</th><th scope="col"><span className="visually-hidden">{t('retail.labels.remove')}</span></th></tr></thead>
          <tbody>
            {sheet.map((row) => (
              <tr key={row.product.id}>
                <td>{row.product.name}</td>
                <td><input className="form-control form-control-sm retail-label-copies" inputMode="numeric" aria-label={t('retail.labels.copiesOf', { name: row.product.name })}
                  value={row.copies} onChange={(e) => setCopies(row.product.id, e.target.value)} /></td>
                <td><button type="button" className="btn btn-sm btn-link" aria-label={t('retail.labels.removeOne', { name: row.product.name })} onClick={() => remove(row.product.id)}>{t('retail.labels.remove')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="d-flex flex-wrap align-items-end gap-2 mb-3">
        <div>
          <label htmlFor="retail-labels-size" className="form-label">{t('retail.labels.size')}</label>
          <select id="retail-labels-size" className="form-select" value={size} onChange={(e) => setSize(e.target.value)}>
            {SIZES.map((s) => <option key={s} value={s}>{t(`retail.labels.size.${s}`)}</option>)}
          </select>
        </div>
        <button type="button" className="btn btn-primary" disabled={!result.labels} onClick={print}>{t('retail.labels.print')}</button>
      </div>
      {problem && <p role="alert" className="text-danger">{problem}</p>}

      {result.labels && (
        <div className={`retail-labels-sheet retail-labels-${size}`} aria-label={t('retail.labels.preview')}>
          {result.labels.map((label) => <ShelfLabel key={label.key} label={label} t={t} />)}
        </div>
      )}
    </main>
  );
}
