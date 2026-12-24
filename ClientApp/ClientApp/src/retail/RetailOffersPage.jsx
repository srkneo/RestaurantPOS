import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import CardTable from '../ui/CardTable';
import { isLoose } from './retailBill';
import { BUY_GET, MULTI, dealOf, offerBody } from './retailOffers';

// RTL11b (Mahesh, 15 Dec 2026): the owner's offers on single grocery products, "buy 2 get 1 free" or "3 for ₹100".
// The counter takes them off the bill by itself. Offers are switched off, never removed, so old bills keep their name.
const BLANK = { name: '', kind: BUY_GET, buy: '2', free: '1', price: '', isActive: true };

const formOf = (o) => ({
  name: o.name, kind: o.kind, buy: String(o.buy), free: o.kind === BUY_GET ? String(o.free) : '1',
  price: o.price == null ? '' : String(o.price), isActive: o.isActive,
});

const productOf = (o) => ({ id: o.productId, name: o.productName, unit: o.unit, sellingPrice: o.sellingPrice });

export default function RetailOffersPage() {
  const t = useT();
  const { showToast } = useToast();
  const [rows, setRows] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(BLANK);
  const [product, setProduct] = useState(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/retail/offers?all=true');
      if (res.status === 403) {
        const body = await res.json().catch(() => null);
        setBlocked((body && body.message) || '');
        setLoadState('blocked');
        return;
      }
      if (!res.ok) throw new Error('load');
      setRows(await res.json());
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const open = (o) => {
    setError(null);
    setFound(null);
    setQuery('');
    setEditing(o ?? {});
    setForm(o ? formOf(o) : BLANK);
    setProduct(o ? productOf(o) : null);
  };

  const find = async () => {
    const q = query.trim();
    if (q === '') return;
    setError(null);
    try {
      const res = await fetch(`/api/retail/products?q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error('find');
      const list = await res.json();
      setFound((Array.isArray(list) ? list : []).filter((p) => !isLoose(p.unit)));
    } catch {
      setError(t('pos.networkError'));
    }
  };

  const submit = async () => {
    const result = offerBody(form, product);
    if (result.error) {
      setError(t(result.error, result.values));
      return;
    }
    setBusy(true);
    try {
      const res = await send(editing?.id ? `/api/retail/offers/${editing.id}` : '/api/retail/offers', editing?.id ? 'PUT' : 'POST', result.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      const saved = await res.json();
      setEditing(null);
      showToast(t('retail.offers.saved', { name: saved.name }));
      load();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const deal = (o) => {
    const d = dealOf(o);
    return t(d.key, d.values);
  };

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.offers.title')}</h1>
        {loadState === 'ready' && <button type="button" className="btn btn-primary px-3" onClick={() => open(null)}>{t('retail.offers.add')}</button>}
      </div>
      <p className="pos-hint">{t('retail.offers.hint')}</p>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      {loadState === 'ready' && rows.length === 0 && <StateMessage kind="empty" message={t('retail.offers.empty')} />}
      {loadState === 'ready' && rows.length > 0 && (
        <CardTable>
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>{t('retail.offers.name')}</th>
                <th>{t('retail.offers.product')}</th>
                <th>{t('retail.offers.deal')}</th>
                <th>{t('retail.offers.state')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id} data-testid={`retail-offer-${o.id}`}>
                  <td>{o.name}</td>
                  <td>{o.productName}</td>
                  <td>{deal(o)}</td>
                  <td>{o.isActive ? t('retail.offers.on') : <span className="text-muted">{t('retail.offers.off')}</span>}</td>
                  <td className="text-end">
                    <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.offers.editOf', { name: o.name })} onClick={() => open(o)}>
                      {t('retail.offers.edit')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardTable>
      )}

      <FormDialog
        open={editing !== null}
        title={editing?.id ? t('retail.offers.editTitle') : t('retail.offers.addTitle')}
        submitLabel={t('retail.offers.save')}
        busy={busy}
        error={error}
        onCancel={() => setEditing(null)}
        onSubmit={submit}
      >
        <div className="row g-3">
          <div className="col-12">
            <Field id="retail-offer-name" label={t('retail.offers.nameLabel')} hint={t('retail.offers.nameHint')}>
              <input id="retail-offer-name" className="form-control" maxLength={60} value={form.name} onChange={setField('name')} />
            </Field>
          </div>
          <div className="col-12">
            <Field id="retail-offer-search" label={t('retail.offers.search')}>
              <div className="d-flex gap-2">
                <input
                  id="retail-offer-search"
                  className="form-control"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }}
                />
                <button type="button" className="btn btn-outline-primary px-3" onClick={find}>{t('retail.offers.find')}</button>
              </div>
            </Field>
            {found !== null && found.length === 0 && <p className="pos-hint mt-2 mb-0">{t('retail.offers.noneFound')}</p>}
            {found !== null && found.length > 0 && (
              <ul className="list-unstyled mt-2 mb-0">
                {found.slice(0, 8).map((p) => (
                  <li key={p.id} className="d-flex align-items-center gap-2 py-1">
                    <span className="me-auto">{p.name} · {formatMoney(p.sellingPrice)}</span>
                    <button
                      type="button"
                      className="btn btn-outline-secondary btn-sm px-3"
                      aria-label={t('retail.offers.pickOne', { name: p.name })}
                      onClick={() => { setProduct(p); setFound(null); }}
                    >
                      {t('retail.offers.pick')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 mb-0" data-testid="retail-offer-product">
              {product
                ? t('retail.offers.chosen', { name: product.name, price: formatMoney(product.sellingPrice) })
                : <span className="text-muted">{t('retail.offers.noProduct')}</span>}
            </p>
          </div>
          <div className="col-12">
            <Field id="retail-offer-kind" label={t('retail.offers.kind')}>
              <select id="retail-offer-kind" className="form-select" value={form.kind} onChange={setField('kind')}>
                <option value={BUY_GET}>{t('retail.offers.kind.buyget')}</option>
                <option value={MULTI}>{t('retail.offers.kind.multi')}</option>
              </select>
            </Field>
          </div>
          <div className="col-6">
            <Field id="retail-offer-buy" label={form.kind === BUY_GET ? t('retail.offers.buyLabel') : t('retail.offers.setLabel')}>
              <input id="retail-offer-buy" className="form-control" inputMode="numeric" value={form.buy} onChange={setField('buy')} />
            </Field>
          </div>
          <div className="col-6">
            {form.kind === BUY_GET ? (
              <Field id="retail-offer-free" label={t('retail.offers.freeLabel')}>
                <input id="retail-offer-free" className="form-control" inputMode="numeric" value={form.free} onChange={setField('free')} />
              </Field>
            ) : (
              <Field id="retail-offer-price" label={t('retail.offers.priceLabel')}>
                <input id="retail-offer-price" className="form-control" inputMode="decimal" value={form.price} onChange={setField('price')} />
              </Field>
            )}
          </div>
          <div className="col-12 form-check ms-2">
            <input id="retail-offer-on" type="checkbox" className="form-check-input" checked={form.isActive} onChange={setField('isActive')} />
            <label htmlFor="retail-offer-on" className="form-check-label">{t('retail.offers.activeLabel')}</label>
          </div>
        </div>
      </FormDialog>
    </main>
  );
}
