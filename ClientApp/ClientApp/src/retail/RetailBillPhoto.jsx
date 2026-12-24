import React, { useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { readErrors, send } from '../ui/forms';
import { formatMoney } from '../ui/format';
import { MAX_PHOTOS, photoForm } from './billPhoto';

// SBP1 (owner, 23 Dec 2026): photos of the supplier's paper bill fill the bill form. onBill gets the top of the bill, onLine a product with what the
// bill says about it. A name that fits no product for sure is asked here, and remembered for the next bill.
export default function RetailBillPhoto({ onBill, onLine }) {
  const t = useT();
  const boxRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bill, setBill] = useState(null);
  const [asks, setAsks] = useState([]);

  const read = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    if (files.length > MAX_PHOTOS) {
      setError(t('retail.purchases.photo.tooMany', { count: MAX_PHOTOS }));
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/retail/purchases/photo', { method: 'POST', body: await photoForm(files) });
      if (!res.ok) {
        setError(res.status === 503 ? t('retail.purchases.photo.off') : (await readErrors(res)).general || t('common.error'));
        return;
      }
      const data = await res.json();
      onBill(data);
      data.lines.filter((l) => l.product).forEach((l) => onLine(l.product, l));
      setAsks(data.lines.filter((l) => !l.product).map((l, i) => ({ key: `${i}-${l.name}`, read: l, choices: l.choices ?? [], q: '', none: false })));
      setBill({ total: data.total, found: data.lines.filter((l) => l.product).length });
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const change = (key, value) => setAsks((all) => all.map((a) => (a.key === key ? { ...a, ...value } : a)));
  const drop = (key) => setAsks((all) => all.filter((a) => a.key !== key));

  const pick = async (ask, id) => {
    try {
      const res = await fetch(`/api/retail/products/${id}`);
      if (!res.ok) throw new Error('product');
      onLine(await res.json(), ask.read);
      drop(ask.key);
      setError('');
    } catch {
      setError(t('pos.networkError'));
      return;
    }
    // Only a help for the next bill: this one goes on without it.
    send('/api/retail/purchases/photo/names', 'POST', { names: [{ name: ask.read.name, productId: id }] }).catch(() => {});
  };

  const find = async (e, ask) => {
    e.preventDefault();
    if (!ask.q.trim()) return;
    try {
      const res = await fetch(`/api/retail/products?q=${encodeURIComponent(ask.q.trim())}`);
      const list = res.ok ? await res.json() : [];
      change(ask.key, { choices: list.slice(0, 8), none: list.length === 0 });
    } catch {
      setError(t('pos.networkError'));
    }
  };

  return (
    <section className="pos-card p-3 mb-3" aria-label={t('retail.purchases.photo.title')}>
      <div className="d-flex flex-wrap align-items-center gap-3">
        <div className="me-auto">
          <strong>{t('retail.purchases.photo.title')}</strong>
          <div className="small text-muted">{t('retail.purchases.photo.hint', { count: MAX_PHOTOS })}</div>
        </div>
        <input ref={boxRef} type="file" className="visually-hidden" tabIndex={-1} aria-label={t('retail.purchases.photo.choose')} accept="image/jpeg,image/png,image/webp" multiple onChange={read} />
        <button type="button" className="btn btn-outline-primary px-3" disabled={busy} onClick={() => boxRef.current?.click()}>
          {t(busy ? 'retail.purchases.photo.reading' : 'retail.purchases.photo.choose')}
        </button>
      </div>
      {error && <p className="text-danger mt-2 mb-0" role="alert">{error}</p>}
      {bill && (
        <p className="mt-2 mb-0" role="status">
          {t('retail.purchases.photo.done', { count: bill.found })}
          {bill.total ? ` ${t('retail.purchases.photo.total', { amount: formatMoney(bill.total) })}` : ''}
        </p>
      )}
      {asks.length > 0 && (
        <div className="mt-3">
          <strong>{t('retail.purchases.photo.which')}</strong>
          <ul className="list-group mt-2">
            {asks.map((a) => (
              <li key={a.key} className="list-group-item" data-testid="retail-photo-ask">
                <div className="d-flex flex-wrap align-items-center gap-2">
                  <span className="me-auto">{a.read.name} <span className="text-muted">{t('retail.purchases.photo.line', { quantity: a.read.quantity, rate: formatMoney(a.read.rate) })}</span></span>
                  <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.purchases.photo.skipOf', { name: a.read.name })} onClick={() => drop(a.key)}>{t('retail.purchases.photo.skip')}</button>
                </div>
                <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
                  {a.choices.map((c) => <button key={c.id} type="button" className="btn btn-outline-primary btn-sm px-3" onClick={() => pick(a, c.id)}>{c.name}</button>)}
                  <form role="search" className="d-flex gap-2" onSubmit={(e) => find(e, a)}>
                    <input className="form-control form-control-sm" aria-label={t('retail.purchases.photo.findOf', { name: a.read.name })} placeholder={t('retail.purchases.photo.find')} value={a.q} onChange={(e) => change(a.key, { q: e.target.value, none: false })} />
                    <button type="submit" className="btn btn-outline-secondary btn-sm px-3">{t('retail.purchases.searchButton')}</button>
                  </form>
                  {a.none && <span className="small text-danger">{t('retail.purchases.photo.none')}</span>}
                </div>
              </li>
            ))}
          </ul>
          <p className="pos-hint mt-2 mb-0">{t('retail.purchases.photo.newProduct')}</p>
        </div>
      )}
    </section>
  );
}
