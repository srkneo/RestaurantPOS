import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import DialogHeader from '../ui/DialogHeader';
import StateMessage from '../ui/StateMessage';
import Icon from '../ui/Icon';
import { groupTables } from './tableSections';
import { clampQty, moveBody, moveTargets, roundsOf } from './moveItems';
import './MoveItemsDialog.css';

// MOVE1b (Mahesh, 13 Dec 2026): move one KOT round or some items of a running table to another table. Running targets get
// the items as a new round on their token; a free table gets a new token. Tables with a printed or paid bill are not offered.
export default function MoveItemsDialog({ orderId, onClose, onMoved }) {
  const t = useT();
  const { showToast } = useToast();
  const [state, setState] = useState('loading');
  const [order, setOrder] = useState(null);
  const [tables, setTables] = useState([]);
  const [mode, setMode] = useState('round');
  const [round, setRound] = useState(null);
  const [qty, setQty] = useState({});
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setState('loading');
    setError('');
    try {
      const [orderRes, tablesRes] = await Promise.all([fetch(`/api/orders/${orderId}`), fetch('/api/tables')]);
      if (!orderRes.ok || !tablesRes.ok) throw new Error('load');
      const loaded = await orderRes.json();
      setOrder(loaded);
      setTables(await tablesRes.json());
      const rounds = roundsOf(loaded);
      setRound(rounds.length > 0 ? rounds[rounds.length - 1].round : null);
      setQty({});
      setTarget(null);
      setState('ready');
    } catch {
      setState('error');
    }
  }, [orderId]);

  useEffect(() => {
    if (orderId) void load();
  }, [orderId, load]);

  if (!orderId) return null;

  const fromTable = order?.table?.tableNumber ?? '';
  const choices = moveTargets(tables, order?.tableId);
  const groups = groupTables(choices);
  const named = groups.some((g) => g.name);
  const rounds = roundsOf(order);

  const submit = async (e) => {
    e.preventDefault();
    const body = moveBody(order, mode, round, qty, target);
    if (!body) {
      setError(t('move.pickSomething'));
      return;
    }
    setBusy(true);
    setError('');
    const res = await fetch(`/api/orders/${orderId}/move-items`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      const tb = tables.find((x) => x.id === target);
      showToast(t('move.done', { number: tb?.tableNumber ?? '' }));
      onMoved?.();
      onClose();
      return;
    }
    const data = res ? await res.json().catch(() => null) : null;
    setError(data?.message || t('common.error'));
  };

  return (
    <div className="pos-overlay" role="presentation" onClick={onClose}>
      <form className="pos-dialog pos-move-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="move-items-title"
        onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <DialogHeader id="move-items-title" onClose={onClose} title={t('move.title', { number: fromTable })} />
        {state === 'loading' && <StateMessage kind="loading" />}
        {state === 'error' && <StateMessage kind="error" onRetry={load} />}
        {state === 'ready' && (
          <>
            <div className="btn-group" role="group">
              <button type="button" className={`btn ${mode === 'round' ? 'btn-primary' : 'btn-outline-primary'}`} aria-pressed={mode === 'round'}
                onClick={() => setMode('round')}>{t('move.byRound')}</button>
              <button type="button" className={`btn ${mode === 'items' ? 'btn-primary' : 'btn-outline-primary'}`} aria-pressed={mode === 'items'}
                onClick={() => setMode('items')}>{t('move.byItems')}</button>
            </div>

            {mode === 'round' && (
              <fieldset className="pos-move-rounds">
                {rounds.map((r) => (
                  <label key={r.round} className={`pos-move-round${round === r.round ? ' selected' : ''}`}>
                    <input type="radio" className="form-check-input" name="move-round" checked={round === r.round}
                      onChange={() => setRound(r.round)} data-testid={`move-round-${r.round}`} />
                    <div className="pos-move-round-body">
                      <span className="fw-semibold">{t('move.round', { round: r.round, count: r.count })}</span>
                      <ul className="small text-muted pos-move-round-items">
                        {(order.items ?? []).filter((i) => (i.round ?? 1) === r.round).map((i) => <li key={i.id}>{`${i.quantity} x ${i.itemName}`}</li>)}
                      </ul>
                    </div>
                  </label>
                ))}
              </fieldset>
            )}

            {mode === 'items' && (
              <div className="d-flex flex-column gap-2">
                <div className="d-flex gap-2">
                  <button type="button" className="btn btn-outline-primary btn-sm" data-testid="move-select-all"
                    onClick={() => setQty(Object.fromEntries((order.items ?? []).map((i) => [i.id, i.quantity])))}>
                    {t('move.selectAll')}
                  </button>
                  <button type="button" className="btn btn-outline-secondary btn-sm" data-testid="move-clear-all"
                    disabled={!Object.values(qty).some((v) => v > 0)} onClick={() => setQty({})}>
                    {t('move.clearAll')}
                  </button>
                </div>
                <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
                  {(order.items ?? []).map((i) => (
                    <li key={i.id} className="d-flex align-items-center gap-2">
                      <input type="number" className="form-control form-control-sm" style={{ width: '5rem' }} min={0} max={i.quantity}
                        inputMode="numeric" aria-label={t('move.qty', { name: i.itemName })} data-testid={`move-qty-${i.id}`}
                        value={qty[i.id] ?? 0} onChange={(e) => setQty((q) => ({ ...q, [i.id]: clampQty(e.target.value, i.quantity) }))} />
                      <span>{`/ ${i.quantity} x ${i.itemName}`}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <div className="form-label">{t('move.toTable')}</div>
              {choices.length === 0 && <div className="text-muted">{t('move.noTables')}</div>}
              {groups.map((g) => (
                <section key={g.name || '-'} className="pos-move-section" aria-label={g.name || t('tableView.otherTables')}>
                  {named && <h3 className="pos-move-section-title">{g.name || t('tableView.otherTables')}</h3>}
                  <div className="pos-move-tiles">
                    {g.tables.map((tb) => (
                      <button key={tb.id} type="button" data-testid={`move-table-${tb.id}`} aria-pressed={target === tb.id}
                        className={`pos-table-tile pos-move-tile pos-tile-${(tb.status ?? 'Free').toLowerCase()}${target === tb.id ? ' active' : ''}`}
                        onClick={() => setTarget(tb.id)}>
                        <span className="pos-tile-number">{tb.tableNumber}</span>
                        {tb.status === 'Occupied' && <span className="small">{t('move.running')}</span>}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            {error && <div className="alert alert-danger py-2 mb-0" role="alert">{error}</div>}
            <button type="submit" className="btn btn-primary" disabled={busy} data-testid="move-confirm">
              <Icon name="right-left" className="me-1" />{t('move.confirm')}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
