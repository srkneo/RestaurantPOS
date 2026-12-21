import React, { useEffect, useMemo, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import Icon from '../ui/Icon';
import { useAuth } from '../AuthContext';
import { useToast } from '../ui/ToastContext';
import { printDocument } from '../print/directPrint';
import { autoPrintAllowed } from '../print/autoPrint';

// ADDITEM1 (Mahesh, 21 Dec 2026): add forgotten dishes straight from the Bill window on any open order
// or unpaid bill with no payments yet (reuses POST /api/orders/{id}/add-items).
const MAX_SHOWN = 10;

// ADDITEM1b (Claude review, 21 Dec 2026): the menu marks weighed dishes with sellUnit kg/litre and add-on groups as groups
// (same fields as POSMenu.jsx); those need the POS dialogs, so they are not added here.
const needsPosOnly = (item) => Boolean(item.sellUnit === 'kg' || item.sellUnit === 'litre' || (item.groups?.length ?? 0) > 0);

export function filterQuickItems(items = [], query = '') {
  const q = String(query).trim().toLowerCase();
  const available = items.filter((i) => i.isAvailable !== false && !i.isOpenItem);
  const matched = !q
    ? available
    : available.filter((i) => String(i.name ?? '').toLowerCase().includes(q) || String(i.shortCode ?? '').toLowerCase() === q);
  const exactCode = (i) => (q !== '' && String(i.shortCode ?? '').toLowerCase() === q ? 1 : 0);
  return [...matched]
    .sort((a, b) => exactCode(b) - exactCode(a) || Number(!!b.isFavorite) - Number(!!a.isFavorite) || String(a.name ?? '').localeCompare(String(b.name ?? '')))
    .slice(0, MAX_SHOWN);
}

export default function QuickAddItemsPanel({ orderId, onDone, onCancel }) {
  const t = useT();
  const auth = useAuth();
  const toast = useToast();
  const showToast = toast?.showToast ?? (() => {});
  const [order, setOrder] = useState(null);
  const [menu, setMenu] = useState(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState([]); // { key, menuItemId, variantId, name, price, quantity }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [orderRes, menuRes] = await Promise.all([fetch(`/api/orders/${orderId}`), fetch('/api/menuitems')]);
        const orderData = orderRes?.ok ? await orderRes.json() : null;
        const menuData = menuRes?.ok ? await menuRes.json() : [];
        if (!alive) return;
        if (!orderData) {
          setError(t('common.error'));
          setOrder({ failed: true });
        } else {
          setOrder(orderData);
        }
        setMenu(Array.isArray(menuData) ? menuData : []);
      } catch {
        if (!alive) return;
        setError(t('pos.networkError'));
        setOrder({ failed: true });
        setMenu([]);
      }
    })();
    return () => { alive = false; };
  }, [orderId, t]);

  const results = useMemo(() => filterQuickItems(menu ?? [], query), [menu, query]);
  const totalQty = picked.reduce((sum, l) => sum + l.quantity, 0);

  const addLine = (item, variant = null) => {
    const key = variant ? `${item.id}:${variant.id}` : String(item.id);
    const name = variant ? `${item.name} (${variant.name})` : item.name;
    const price = Number(variant ? variant.price : item.price);
    setError('');
    setPicked((prev) => {
      const idx = prev.findIndex((l) => l.key === key);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [...prev, { key, menuItemId: item.id, variantId: variant?.id ?? null, name, price, quantity: 1 }];
    });
  };

  const stepQty = (key, delta) => {
    setPicked((prev) => prev
      .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
      .filter((l) => l.quantity > 0));
  };

  const save = async () => {
    if (!order || order.failed || picked.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/orders/${orderId}/add-items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: order.version,
          items: picked.map((l) => ({
            menuItemId: l.menuItemId,
            quantity: l.quantity,
            ...(l.variantId != null ? { variantId: l.variantId } : {}),
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.message || t('common.error'));
        return;
      }
      // ADDITEM1b: the new round's KOT prints by itself when this device has auto-print KOT on (same as the POS, PRN5b).
      const round = Math.max(1, ...(data.items ?? []).map((i) => i.round ?? 1));
      if (autoPrintAllowed('kot', auth?.user?.roles ?? [])) {
        void Promise.resolve(printDocument({ kind: 'kot', id: orderId, round: round > 1 ? round : null, showToast, t })).catch(() => {});
      }
      onDone?.(data, totalQty);
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const loading = order == null || menu == null;

  return (
    <section className="border rounded p-2 d-flex flex-column gap-2 w-100" aria-labelledby="quick-add-title" data-testid="quick-add-panel">
      <h3 id="quick-add-title" className="h6 mb-0"><Icon name="plus" className="me-1" />{t('quickAdd.title')}</h3>
      <div className="form-text mt-0">{t('quickAdd.help')}</div>

      {loading ? (
        <div className="small text-body-secondary">{t('common.loading')}</div>
      ) : (
        <>
          <input
            type="search"
            className="form-control form-control-sm"
            aria-label={t('quickAdd.search')}
            placeholder={t('quickAdd.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />

          <div className="d-flex flex-column gap-1" style={{ maxHeight: '180px', overflowY: 'auto' }} data-testid="quick-add-results">
            {results.length === 0 ? (
              <div className="small text-body-secondary py-1">{t('pos.noItems')}</div>
            ) : results.map((item) => {
              const disabled = needsPosOnly(item);
              const variants = item.variants ?? [];
              if (variants.length > 0 && !disabled) {
                return (
                  <div key={item.id} className="d-flex flex-wrap align-items-center justify-content-between gap-1 border rounded px-2 py-1">
                    <span className="small fw-semibold">{item.name}</span>
                    <div className="d-flex flex-wrap gap-1">
                      {variants.map((v) => (
                        <button key={v.id} type="button" className="btn btn-outline-primary btn-sm" onClick={() => addLine(item, v)}>
                          {v.name} · {formatMoney(v.price)}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }
              return (
                <button key={item.id} type="button" className="btn btn-outline-secondary btn-sm d-flex justify-content-between align-items-center gap-2 text-start"
                  disabled={disabled} onClick={() => addLine(item)}>
                  <span>{item.name}</span>
                  <span className="small text-body-secondary">
                    {disabled ? t('quickAdd.usePos') : formatMoney(item.price)}
                  </span>
                </button>
              );
            })}
          </div>

          {picked.length > 0 && (
            <ul className="list-unstyled mb-0 border-top pt-2 d-flex flex-column gap-1" data-testid="quick-add-picked">
              {picked.map((l) => (
                <li key={l.key} className="d-flex align-items-center gap-2">
                  <span className="flex-grow-1 small fw-semibold">{l.name}</span>
                  <span className="small text-body-secondary">{formatMoney(l.price * l.quantity)}</span>
                  <button type="button" className="btn btn-outline-secondary btn-sm" aria-label={t('pos.oneLess', { name: l.name })} onClick={() => stepQty(l.key, -1)}>−</button>
                  <span className="small fw-bold" style={{ minWidth: '18px', textAlign: 'center' }}>{l.quantity}</span>
                  <button type="button" className="btn btn-outline-secondary btn-sm" aria-label={t('pos.oneMore', { name: l.name })} onClick={() => stepQty(l.key, 1)}>+</button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {error && <div className="alert alert-danger py-1 px-2 mb-0 small" role="alert">{error}</div>}

      <div className="d-flex gap-2 justify-content-end">
        <button type="button" className="btn btn-outline-secondary btn-sm" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || loading || order?.failed || picked.length === 0} onClick={save}>
          {totalQty > 0 ? t('quickAdd.saveCount', { count: totalQty }) : t('quickAdd.save')}
        </button>
      </div>
    </section>
  );
}
