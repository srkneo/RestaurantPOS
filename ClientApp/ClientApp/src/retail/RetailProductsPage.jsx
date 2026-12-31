import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import '../components/OrderHistory.css';
import RetailScaleSettings from './RetailScaleSettings';
import CameraScan from './CameraScan';
import RetailStarterPanel from './RetailStarterPanel';
import RetailImportPanel from './RetailImportPanel';
import { onPhoneAlone } from '../phone/where';
import { pluOf } from './retailScale';

// RTL02 (Mahesh, 15 Dec 2026): the grocery product master. The owner adds products with their barcodes (scan each one),
// MRP, selling price, HSN and GST. The server checks every rule; this page checks only what it can say before sending.
export const UNITS = ['piece', 'kg', 'litre', 'pack'];
export const GST_RATES = [0, 0.25, 1.5, 3, 5, 12, 18, 28, 40];

const BLANK = { name: '', localName: '', category: '', brand: '', shortCode: '', plu: '', hsn: '', gstRate: '5', mrp: '', sellingPrice: '', costPrice: '', unit: 'piece', barcodes: '', isActive: true };

// One code per line (a scanner ends each scan with Enter) or separated by commas; upper case, no repeats.
export function barcodeList(text) {
  const codes = String(text ?? '').split(/[\n,]/).map((c) => c.trim().toUpperCase()).filter((c) => c.length > 0);
  return Array.from(new Set(codes));
}

function number(text) {
  const raw = String(text ?? '').trim();
  if (raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : Number.NaN;
}

// The body for POST/PUT, or { error } with the key of the message to show.
export function productBody(form) {
  const mrp = number(form.mrp);
  const sellingPrice = number(form.sellingPrice);
  const costPrice = number(form.costPrice);
  const gstRate = number(form.gstRate);
  if ([mrp, sellingPrice, costPrice, gstRate].some((n) => Number.isNaN(n)) || mrp === null || sellingPrice === null) {
    return { error: 'retail.products.numbersOnly' };
  }
  if (sellingPrice > mrp) return { error: 'retail.products.priceOverMrp' };
  // P6-04b: the PLU the weighing scale knows the item by, 1 to 99999 or not set.
  const plu = pluOf(form.plu);
  if (plu.error) return { error: plu.error };
  const text = (value) => (String(value ?? '').trim() === '' ? null : String(value).trim());
  return {
    body: {
      name: form.name.trim(),
      localName: text(form.localName),
      // P6-05b: the shelf group and the maker, used by the owner's price rules.
      category: text(form.category),
      brand: text(form.brand),
      shortCode: text(form.shortCode),
      plu: plu.plu,
      hsn: text(form.hsn),
      gstRate: gstRate ?? 0,
      mrp,
      sellingPrice,
      costPrice,
      unit: form.unit,
      isActive: form.isActive,
      barcodes: barcodeList(form.barcodes),
    },
  };
}

const formOf = (p) => ({
  name: p.name, localName: p.localName ?? '', category: p.category ?? '', brand: p.brand ?? '', shortCode: p.shortCode ?? '', plu: p.plu == null ? '' : String(p.plu), hsn: p.hsn ?? '', gstRate: String(p.gstRate),
  mrp: String(p.mrp), sellingPrice: String(p.sellingPrice), costPrice: p.costPrice == null ? '' : String(p.costPrice),
  unit: p.unit, barcodes: (p.barcodes ?? []).join('\n'), isActive: p.isActive,
});

// RTL05c: a maker's barcode found in the shared catalog fills what the shop has not typed yet; GST and unit come from the
// catalog, and the code joins the barcode list. The selling price is never filled: the owner types it.
export function fillFromCatalog(form, item) {
  const keep = (value, fallback) => (String(value ?? '').trim() !== '' ? value : (fallback ?? ''));
  return {
    ...form,
    name: keep(form.name, item.name),
    localName: keep(form.localName, item.localName),
    // P6-05b: the catalog's category and brand, when the owner has not typed one.
    category: keep(form.category, item.category),
    brand: keep(form.brand, item.brand),
    hsn: keep(form.hsn, item.hsn),
    gstRate: String(item.gstRate),
    unit: item.unit,
    mrp: keep(form.mrp, item.lastMrp == null ? '' : String(item.lastMrp)),
    barcodes: barcodeList(`${form.barcodes}\n${item.barcode}`).join('\n'),
  };
}

// P6-05b: the categories (or brands) the listed products use, once each, for the boxes' suggestions.
export function groupsOf(products, key) {
  const seen = new Map();
  for (const p of products ?? []) {
    const value = String(p[key] ?? '').trim();
    if (value !== '' && !seen.has(value.toLowerCase())) seen.set(value.toLowerCase(), value);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

// RTL05c: a code the catalog does not have still goes into the barcode list.
export function withBarcode(form, code) {
  return { ...form, barcodes: barcodeList(`${form.barcodes}\n${code}`).join('\n') };
}

export default function RetailProductsPage() {
  const t = useT();
  const { showToast } = useToast();
  const [products, setProducts] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(BLANK);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [lookup, setLookup] = useState('');
  const [lookupNote, setLookupNote] = useState(null);
  const [looking, setLooking] = useState(false);

  const load = useCallback(async (text) => {
    try {
      const q = (text ?? '').trim();
      const res = await fetch(`/api/retail/products?all=true${q ? `&q=${encodeURIComponent(q)}` : ''}`);
      if (res.status === 403) {
        const body = await res.json().catch(() => null);
        setBlocked((body && body.message) || '');
        setLoadState('blocked');
        return;
      }
      if (!res.ok) throw new Error('load');
      setProducts(await res.json());
      setSearched(q);
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    load('');
  }, [load]);

  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const open = (p) => {
    setErrors({});
    setEditing(p ?? {});
    setForm(p ? formOf(p) : BLANK);
    setLookup('');
    setLookupNote(null);
  };

  const submit = async () => {
    const result = productBody(form);
    if (result.error) {
      setErrors({ general: t(result.error) });
      return;
    }
    setBusy(true);
    try {
      const res = await send(editing?.id ? `/api/retail/products/${editing.id}` : '/api/retail/products', editing?.id ? 'PUT' : 'POST', result.body);
      if (!res.ok) {
        setErrors(await readErrors(res));
        return;
      }
      const saved = await res.json();
      setEditing(null);
      showToast(t('retail.products.saved', { name: saved.name }));
      load(searched);
    } catch {
      setErrors({ general: t('pos.networkError') });
    } finally {
      setBusy(false);
    }
  };

  // RTL05c: scan a maker's barcode in the add form; the shared catalog fills the rest. Enter (sent by the scanner)
  // looks the code up instead of saving the form.
  const lookupCode = async (scanned) => {
    const code = (typeof scanned === 'string' ? scanned : lookup).trim().toUpperCase();
    if (!code || looking) return;
    setLooking(true);
    try {
      const res = await fetch(`/api/catalog/barcode/${encodeURIComponent(code)}`);
      if (res.ok) {
        const item = await res.json();
        setForm((f) => fillFromCatalog(f, item));
        const filled = item.mrpSeenOn ? t('retail.catalog.filledSeen', { date: item.mrpSeenOn }) : t('retail.catalog.filled');
        // P6-06c (Mahesh, 15 Dec 2026): rows from Open Food Facts name their source, as the ODbL licence asks.
        setLookupNote({ kind: 'found', text: item.source === 'off' ? `${filled} ${t('retail.catalog.fromOff')}` : filled });
        setLookup('');
      } else if (res.status === 404) {
        setForm((f) => withBarcode(f, code));
        setLookupNote({ kind: 'missing', text: t('retail.catalog.missing') });
        setLookup('');
      } else {
        const body = await res.json().catch(() => null);
        setLookupNote({ kind: 'error', text: (body && body.message) || t('retail.catalog.failed') });
      }
    } catch {
      setLookupNote({ kind: 'error', text: t('pos.networkError') });
    } finally {
      setLooking(false);
    }
  };

  const search = (e) => {
    e.preventDefault();
    load(query);
  };

  const generalError = errors.general !== undefined ? (errors.general || t('common.error')) : null;

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center">
        <h1 className="mb-0">{t('retail.products.title')}</h1>
        {loadState === 'ready' && (
          <button type="button" className="btn btn-primary px-3 ms-auto" onClick={() => open(null)}>{t('retail.products.add')}</button>
        )}
      </div>

      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={() => load(searched)} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}

      {loadState === 'ready' && (
        <>
          <div className="retail-panels">
          <RetailScaleSettings />
          <RetailStarterPanel onChanged={() => load(searched)} />
          {!onPhoneAlone() && <RetailImportPanel onChanged={() => load(searched)} />}
          </div>
          <form className="d-flex gap-2 mb-3" role="search" onSubmit={search}>
            <input
              type="search"
              className="form-control"
              aria-label={t('retail.products.search')}
              placeholder={t('retail.products.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit" className="btn btn-outline-secondary px-3">{t('retail.products.find')}</button>
          </form>

          {products.length === 0 && (
            <StateMessage kind="empty" message={searched ? t('retail.products.noMatch', { text: searched }) : t('retail.products.none')} />
          )}
          {products.length > 0 && (
            <div className="pos-card table-responsive pos-cards-wrap">
              <table className="table align-middle pos-cards-table">
                <thead>
                  <tr>
                    <th>{t('retail.products.name')}</th>
                    <th>{t('retail.products.colCodes')}</th>
                    <th>{t('retail.products.colMrp')}</th>
                    <th>{t('retail.products.colPrice')}</th>
                    <th>{t('retail.products.colGst')}</th>
                    <th>{t('retail.products.status')}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id} data-testid={`retail-product-${p.id}`}>
                      <td className="fw-semibold pos-cards-head-cell">
                        {p.name}
                        {p.localName && <div className="pos-hint mb-0">{p.localName}</div>}
                        {(p.brand || p.category) && <div className="pos-hint mb-0">{[p.brand, p.category].filter(Boolean).join(' · ')}</div>}
                      </td>
                      <td data-label={t('retail.products.colCodes')}>
                        {[p.shortCode, p.plu != null && t('retail.products.pluShort', { plu: p.plu }), p.barcodes[0]].filter(Boolean).join(' · ')}
                        {p.barcodes.length > 1 && ` ${t('retail.products.moreCodes', { count: p.barcodes.length - 1 })}`}
                      </td>
                      <td data-label={t('retail.products.colMrp')}>{formatMoney(p.mrp)}</td>
                      <td data-label={t('retail.products.colPrice')}>
                        {formatMoney(p.sellingPrice)} / {t(`retail.unit.${p.unit}`)}
                        {Number(p.saving) > 0 && <div className="pos-hint mb-0">{t('retail.products.saving', { amount: formatMoney(p.saving) })}</div>}
                        {p.todayPrice != null && (
                          <div className="pos-hint mb-0 text-success" data-testid={`retail-product-today-${p.id}`}>
                            {t('retail.products.todayPrice', { price: formatMoney(p.todayPrice), rule: p.priceRule })}
                          </div>
                        )}
                      </td>
                      <td data-label={t('retail.products.colGst')}>{`${Number(p.gstRate)}%`}{p.hsn && ` · HSN ${p.hsn}`}</td>
                      <td data-label={t('retail.products.status')}>
                        <span className={`pos-status ${p.isActive ? 'pos-status-active' : 'pos-status-inactive'}`}>
                          {p.isActive ? t('retail.products.on') : t('retail.products.off')}
                        </span>
                      </td>
                      <td className="pos-cards-actions-cell">
                        <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => open(p)}>{t('retail.products.edit')}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <FormDialog
        open={editing !== null}
        title={editing?.id ? t('retail.products.editTitle', { name: editing.name }) : t('retail.products.add')}
        submitLabel={t('retail.products.save')}
        busy={busy}
        error={generalError}
        onCancel={() => setEditing(null)}
        onSubmit={submit}
      >
        {!editing?.id && (
          <div className="mb-3" data-testid="retail-catalog-lookup">
            <Field id="rp-lookup" label={t('retail.catalog.lookup')} hint={t('retail.catalog.lookupHint')}>
              <div className="d-flex gap-2">
                <input
                  id="rp-lookup"
                  className="form-control"
                  inputMode="numeric"
                  autoComplete="off"
                  value={lookup}
                  onChange={(e) => setLookup(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      lookupCode();
                    }
                  }}
                />
                <CameraScan once onScan={lookupCode} />
                <button type="button" className="btn btn-outline-secondary px-3" onClick={lookupCode} disabled={looking || lookup.trim() === ''}>
                  {t('retail.catalog.fill')}
                </button>
              </div>
            </Field>
            {lookupNote && (
              <div role={lookupNote.kind === 'error' ? 'alert' : 'status'} className={`pos-hint mb-0${lookupNote.kind === 'error' ? ' text-danger' : ''}`}>
                {lookupNote.text}
              </div>
            )}
          </div>
        )}
        <div className="row g-3">
          <div className="col-md-6">
            <Field id="rp-name" label={t('retail.products.name')} error={errors.name}>
              <input id="rp-name" className="form-control" value={form.name} onChange={setField('name')} maxLength={200} required />
            </Field>
          </div>
          <div className="col-md-6">
            <Field id="rp-local" label={t('retail.products.localName')}>
              <input id="rp-local" className="form-control" value={form.localName} onChange={setField('localName')} maxLength={200} />
            </Field>
          </div>
          <div className="col-md-6">
            <Field id="rp-category" label={t('retail.products.category')} hint={t('retail.products.categoryHint')}>
              <input id="rp-category" className="form-control" list="rp-categories" value={form.category} onChange={setField('category')} maxLength={60} />
            </Field>
            <datalist id="rp-categories">
              {groupsOf(products, 'category').map((c) => <option key={c} value={c} />)}
            </datalist>
          </div>
          <div className="col-md-6">
            <Field id="rp-brand" label={t('retail.products.brand')}>
              <input id="rp-brand" className="form-control" list="rp-brands" value={form.brand} onChange={setField('brand')} maxLength={100} />
            </Field>
            <datalist id="rp-brands">
              {groupsOf(products, 'brand').map((b) => <option key={b} value={b} />)}
            </datalist>
          </div>
          <div className="col-md-4">
            <Field id="rp-short" label={t('retail.products.shortCode')} hint={t('retail.products.shortHint')}>
              <input id="rp-short" className="form-control" value={form.shortCode} onChange={setField('shortCode')} maxLength={20} />
            </Field>
          </div>
          <div className="col-md-4">
            <Field id="rp-plu" label={t('retail.products.plu')} hint={t('retail.products.pluHint')}>
              <input id="rp-plu" className="form-control" inputMode="numeric" value={form.plu} onChange={setField('plu')} maxLength={5} />
            </Field>
          </div>
          <div className="col-md-4">
            <Field id="rp-hsn" label={t('retail.products.hsn')}>
              <input id="rp-hsn" className="form-control" inputMode="numeric" value={form.hsn} onChange={setField('hsn')} maxLength={8} />
            </Field>
          </div>
          <div className="col-md-4">
            <Field id="rp-gst" label={t('retail.products.gst')}>
              <select id="rp-gst" className="form-select" value={form.gstRate} onChange={setField('gstRate')}>
                {GST_RATES.map((r) => <option key={r} value={String(r)}>{`${r}%`}</option>)}
              </select>
            </Field>
          </div>
          <div className="col-md-4">
            <Field id="rp-mrp" label={t('retail.products.mrp')}>
              <input id="rp-mrp" className="form-control" inputMode="decimal" value={form.mrp} onChange={setField('mrp')} />
            </Field>
          </div>
          <div className="col-md-4">
            <Field id="rp-price" label={t('retail.products.price')} hint={t('retail.products.priceHint')}>
              <input id="rp-price" className="form-control" inputMode="decimal" value={form.sellingPrice} onChange={setField('sellingPrice')} />
            </Field>
          </div>
          <div className="col-md-4">
            <Field id="rp-cost" label={t('retail.products.cost')} hint={t('retail.products.costHint')}>
              <input id="rp-cost" className="form-control" inputMode="decimal" value={form.costPrice} onChange={setField('costPrice')} />
            </Field>
          </div>
          <div className="col-md-4">
            <Field id="rp-unit" label={t('retail.products.unit')}>
              <select id="rp-unit" className="form-select" value={form.unit} onChange={setField('unit')}>
                {UNITS.map((u) => <option key={u} value={u}>{t(`retail.unit.${u}`)}</option>)}
              </select>
            </Field>
          </div>
          <div className="col-md-8">
            <Field id="rp-codes" label={t('retail.products.barcodes')} hint={t('retail.products.barcodesHint')}>
              <textarea id="rp-codes" className="form-control" rows={3} value={form.barcodes} onChange={setField('barcodes')} />
            </Field>
            <CameraScan once words className="mt-2" onScan={(code) => setForm((f) => withBarcode(f, code))} />
          </div>
          <div className="col-12 form-check ms-2">
            <input id="rp-active" type="checkbox" className="form-check-input" checked={form.isActive} onChange={setField('isActive')} />
            <label htmlFor="rp-active" className="form-check-label">{t('retail.products.active')}</label>
          </div>
        </div>
      </FormDialog>
    </main>
  );
}
