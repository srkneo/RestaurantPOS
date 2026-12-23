import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import {
  BLANK_RULE, FIXED, FOR_BRAND, FOR_CATEGORY, FOR_PRODUCT, PERCENT, daysOfRule, dealOfRule, formOfRule, ruleBody, targetOfRule,
} from './retailPriceRules';

// P6-05b (Mahesh, 15 Dec 2026): the owner's price rules. A rule lowers the price of one product, a category or a brand, for
// all days or between two days; the counter and the bill use the lowest price. Rules are switched off, never removed.
const productOf = (r) => (r.productId ? { id: r.productId, name: r.productName } : null);

const STATE_CLASS = { on: 'pos-status-active', later: 'pos-status-preparing', ended: 'pos-status-inactive', off: 'pos-status-inactive' };

export default function RetailPriceRulesPage() {
  const t = useT();
  const { showToast } = useToast();
  const [rows, setRows] = useState([]);
  const [groups, setGroups] = useState({ categories: [], brands: [] });
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(BLANK_RULE);
  const [product, setProduct] = useState(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/retail/price-rules?all=true');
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

  // The categories and brands the products use, offered while typing; the page works without them.
  const loadGroups = useCallback(async () => {
    try {
      const res = await fetch('/api/retail/price-rules/groups');
      if (!res.ok) return;
      const body = await res.json();
      setGroups({ categories: body.categories ?? [], brands: body.brands ?? [] });
    } catch {
      // Typing a category or brand still works.
    }
  }, []);

  useEffect(() => {
    load();
    loadGroups();
  }, [load, loadGroups]);

  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  // A fixed price is for one product only, so a category or brand rule always takes a percent off the MRP.
  const setScope = (e) => {
    const scope = e.target.value;
    setForm((f) => ({ ...f, scope, kind: scope === FOR_PRODUCT ? f.kind : PERCENT }));
  };

  const open = (r) => {
    setError(null);
    setFound(null);
    setQuery('');
    setEditing(r ?? {});
    setForm(r ? formOfRule(r) : BLANK_RULE);
    setProduct(r ? productOf(r) : null);
  };

  const find = async () => {
    const q = query.trim();
    if (q === '') return;
    setError(null);
    try {
      const res = await fetch(`/api/retail/products?q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error('find');
      const list = await res.json();
      setFound(Array.isArray(list) ? list : []);
    } catch {
      setError(t('pos.networkError'));
    }
  };

  const submit = async () => {
    const result = ruleBody(form, product);
    if (result.error) {
      setError(t(result.error, result.values));
      return;
    }
    setBusy(true);
    try {
      const res = await send(editing?.id ? `/api/retail/price-rules/${editing.id}` : '/api/retail/price-rules', editing?.id ? 'PUT' : 'POST', result.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      const saved = await res.json();
      setEditing(null);
      showToast(t('retail.rules.saved', { name: saved.name }));
      load();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const say = (part) => t(part.key, part.values);

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.rules.title')}</h1>
        {loadState === 'ready' && <button type="button" className="btn btn-primary px-3" onClick={() => open(null)}>{t('retail.rules.add')}</button>}
      </div>
      <p className="pos-hint">{t('retail.rules.hint')}</p>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      {loadState === 'ready' && rows.length === 0 && <StateMessage kind="empty" message={t('retail.rules.empty')} />}
      {loadState === 'ready' && rows.length > 0 && (
        <div className="pos-card table-responsive pos-cards-wrap">
          <table className="table align-middle mb-0 pos-cards-table">
            <thead>
              <tr>
                <th>{t('retail.rules.name')}</th>
                <th>{t('retail.rules.for')}</th>
                <th>{t('retail.rules.price')}</th>
                <th>{t('retail.rules.days')}</th>
                <th>{t('retail.rules.state')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-testid={`retail-rule-${r.id}`}>
                  <td className="fw-semibold pos-cards-head-cell">{r.name}</td>
                  <td data-label={t('retail.rules.for')}>
                    {say(targetOfRule(r))}
                    <div className="pos-hint mb-0">{t('retail.rules.productCount', { count: r.products })}</div>
                  </td>
                  <td data-label={t('retail.rules.price')}>{say(dealOfRule(r))}</td>
                  <td data-label={t('retail.rules.days')}>{say(daysOfRule(r))}</td>
                  <td data-label={t('retail.rules.state')}>
                    <span className={`pos-status ${STATE_CLASS[r.state] ?? 'pos-status-inactive'}`}>{t(`retail.rules.state.${r.state}`)}</span>
                  </td>
                  <td className="pos-cards-actions-cell text-end">
                    <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.rules.editOf', { name: r.name })} onClick={() => open(r)}>
                      {t('retail.rules.edit')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <FormDialog
        open={editing !== null}
        title={editing?.id ? t('retail.rules.editTitle') : t('retail.rules.addTitle')}
        submitLabel={t('retail.rules.save')}
        busy={busy}
        error={error}
        onCancel={() => setEditing(null)}
        onSubmit={submit}
      >
        <div className="row g-3">
          <div className="col-12">
            <Field id="retail-rule-name" label={t('retail.rules.nameLabel')} hint={t('retail.rules.nameHint')}>
              <input id="retail-rule-name" className="form-control" maxLength={60} value={form.name} onChange={setField('name')} />
            </Field>
          </div>
          <div className="col-12">
            <Field id="retail-rule-scope" label={t('retail.rules.scope')}>
              <select id="retail-rule-scope" className="form-select" value={form.scope} onChange={setScope}>
                <option value={FOR_PRODUCT}>{t('retail.rules.scope.product')}</option>
                <option value={FOR_CATEGORY}>{t('retail.rules.scope.category')}</option>
                <option value={FOR_BRAND}>{t('retail.rules.scope.brand')}</option>
              </select>
            </Field>
          </div>
          {form.scope === FOR_PRODUCT && (
            <div className="col-12">
              <Field id="retail-rule-search" label={t('retail.rules.search')}>
                <div className="d-flex gap-2">
                  <input
                    id="retail-rule-search"
                    className="form-control"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }}
                  />
                  <button type="button" className="btn btn-outline-primary px-3" onClick={find}>{t('retail.rules.find')}</button>
                </div>
              </Field>
              {found !== null && found.length === 0 && <p className="pos-hint mt-2 mb-0">{t('retail.rules.noneFound')}</p>}
              {found !== null && found.length > 0 && (
                <ul className="list-unstyled mt-2 mb-0">
                  {found.slice(0, 8).map((p) => (
                    <li key={p.id} className="d-flex align-items-center gap-2 py-1">
                      <span className="me-auto">{t('retail.rules.foundLine', { name: p.name, mrp: formatMoney(p.mrp), price: formatMoney(p.sellingPrice) })}</span>
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm px-3"
                        aria-label={t('retail.rules.pickOne', { name: p.name })}
                        onClick={() => { setProduct(p); setFound(null); }}
                      >
                        {t('retail.rules.pick')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 mb-0" data-testid="retail-rule-product">
                {product ? t('retail.rules.chosen', { name: product.name }) : <span className="text-muted">{t('retail.rules.noProduct')}</span>}
              </p>
            </div>
          )}
          {form.scope === FOR_CATEGORY && (
            <div className="col-12">
              <Field id="retail-rule-category" label={t('retail.rules.category')} hint={t('retail.rules.categoryHint')}>
                <input id="retail-rule-category" className="form-control" list="retail-rule-categories" maxLength={60} value={form.category} onChange={setField('category')} />
              </Field>
              <datalist id="retail-rule-categories">
                {groups.categories.map((c) => <option key={c} value={c} />)}
              </datalist>
            </div>
          )}
          {form.scope === FOR_BRAND && (
            <div className="col-12">
              <Field id="retail-rule-brand" label={t('retail.rules.brand')} hint={t('retail.rules.brandHint')}>
                <input id="retail-rule-brand" className="form-control" list="retail-rule-brands" maxLength={100} value={form.brand} onChange={setField('brand')} />
              </Field>
              <datalist id="retail-rule-brands">
                {groups.brands.map((b) => <option key={b} value={b} />)}
              </datalist>
            </div>
          )}
          <div className="col-md-6">
            <Field id="retail-rule-kind" label={t('retail.rules.kind')}>
              <select id="retail-rule-kind" className="form-select" value={form.kind} onChange={setField('kind')}>
                <option value={PERCENT}>{t('retail.rules.kind.percent')}</option>
                {form.scope === FOR_PRODUCT && <option value={FIXED}>{t('retail.rules.kind.fixed')}</option>}
              </select>
            </Field>
          </div>
          <div className="col-md-6">
            {form.kind === FIXED ? (
              <Field id="retail-rule-price" label={t('retail.rules.priceLabel')}>
                <input id="retail-rule-price" className="form-control" inputMode="decimal" value={form.price} onChange={setField('price')} />
              </Field>
            ) : (
              <Field id="retail-rule-percent" label={t('retail.rules.percentLabel')}>
                <input id="retail-rule-percent" className="form-control" inputMode="decimal" value={form.percent} onChange={setField('percent')} />
              </Field>
            )}
          </div>
          <div className="col-md-6">
            <Field id="retail-rule-starts" label={t('retail.rules.startsOn')} hint={t('retail.rules.daysHint')}>
              <input id="retail-rule-starts" type="date" className="form-control" value={form.startsOn} onChange={setField('startsOn')} />
            </Field>
          </div>
          <div className="col-md-6">
            <Field id="retail-rule-ends" label={t('retail.rules.endsOn')}>
              <input id="retail-rule-ends" type="date" className="form-control" value={form.endsOn} onChange={setField('endsOn')} />
            </Field>
          </div>
          <div className="col-12 form-check ms-2">
            <input id="retail-rule-on" type="checkbox" className="form-check-input" checked={form.isActive} onChange={setField('isActive')} />
            <label htmlFor="retail-rule-on" className="form-check-label">{t('retail.rules.activeLabel')}</label>
          </div>
        </div>
      </FormDialog>
    </main>
  );
}
