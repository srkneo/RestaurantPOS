import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import CardTable from '../ui/CardTable';
import { WASTE_REASONS, guessReason, writeOffBody } from './retailWastage';

// RTL07c (Mahesh, 15 Dec 2026): stock of the grocery products at this outlet. Paid bills take stock out and supplier
// bills bring it in; the owner or manager counts the shelf, takes damaged goods out and sets the reorder level here.
const LOOSE = ['kg', 'litre'];
const MAX = 100000;

export function formatQty(quantity, unit) {
  const n = Number(quantity ?? 0);
  return LOOSE.includes(unit) ? n.toFixed(3) : String(Math.round(n));
}

// GAP03b (Mahesh, 15 Dec 2026): damage more than the stock still saves (the count may be wrong), but the dialog warns first.
export function damageMore(dialog, text) {
  if (!dialog || dialog.mode !== 'damage') return false;
  const result = quantityOf(text, dialog.row.unit);
  return !result.error && result.value > Number(dialog.row.onHand);
}

// The number typed in a count, damage or reorder box: { value } or { error } with the key of the message.
export function quantityOf(text, unit, { allowZero = false, allowEmpty = false } = {}) {
  const s = String(text ?? '').trim();
  if (s === '') return allowEmpty ? { value: null } : { error: 'retail.stock.typeQuantity' };
  if (!/^\d+(\.\d+)?$/.test(s)) return { error: 'retail.stock.numbersOnly' };
  const value = Number(s);
  if (value > MAX || (!allowZero && value === 0)) return { error: allowZero ? 'retail.stock.range0' : 'retail.stock.range' };
  const decimals = s.includes('.') ? s.split('.')[1].replace(/0+$/, '').length : 0;
  if (LOOSE.includes(unit) ? decimals > 3 : decimals > 0) return { error: LOOSE.includes(unit) ? 'retail.stock.decimals' : 'retail.stock.whole' };
  return { value };
}

const signed = (quantity, unit) => (Number(quantity) > 0 ? `+${formatQty(quantity, unit)}` : formatQty(quantity, unit));

export default function RetailStockPage() {
  const t = useT();
  const { showToast } = useToast();
  const [rows, setRows] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [text, setText] = useState('');
  const [filter, setFilter] = useState({ q: '', low: false });
  const [dialog, setDialog] = useState(null);
  // P7-03b: reason is the kind of loss of a damage (expired, damaged, lost, own use, other); picked from the typed
  // reason until the owner picks one (picked = true).
  const [form, setForm] = useState({ qty: '', note: '', reason: 'other', picked: false });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [moves, setMoves] = useState(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (filter.q) params.set('q', filter.q);
    if (filter.low) params.set('low', 'true');
    const query = params.toString();
    try {
      const res = await fetch(`/api/retail/stock${query ? `?${query}` : ''}`);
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
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  const unitName = (unit) => t(`retail.unit.${unit}`);

  const open = (mode, row) => {
    setError(null);
    setDialog({ mode, row });
    setForm({ qty: mode === 'reorder' && row.reorderLevel != null ? formatQty(row.reorderLevel, row.unit) : '', note: '', reason: 'other', picked: false });
  };

  const openMoves = async (row) => {
    setMoves({ row, list: [], state: 'loading' });
    try {
      const res = await fetch(`/api/retail/stock/${row.productId}/moves`);
      if (!res.ok) throw new Error('moves');
      setMoves({ row, list: await res.json(), state: 'ready' });
    } catch {
      setMoves({ row, list: [], state: 'error' });
    }
  };

  const submit = async () => {
    const { mode, row } = dialog;
    const result = quantityOf(form.qty, row.unit, { allowZero: mode !== 'damage', allowEmpty: mode === 'reorder' });
    if (result.error) {
      setError(t(result.error));
      return;
    }
    const note = form.note.trim();
    const writeOff = mode === 'damage' ? writeOffBody(result.value, form.reason, note) : null;
    if (writeOff?.error) {
      setError(t(writeOff.error));
      return;
    }
    const base = `/api/retail/stock/${row.productId}`;
    const [url, method, body] = mode === 'count' ? [`${base}/count`, 'POST', { counted: result.value, note: note || null }]
      : mode === 'damage' ? [`${base}/damage`, 'POST', writeOff.body]
        : [`${base}/reorder`, 'PUT', { level: result.value }];
    setBusy(true);
    try {
      const res = await send(url, method, body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      const saved = await res.json();
      setDialog(null);
      if (mode === 'reorder') {
        showToast(t('retail.stock.savedLevel', { name: row.name }));
      } else {
        const qty = `${formatQty(mode === 'damage' ? result.value : saved.onHand, row.unit)} ${unitName(row.unit)}`;
        showToast(t(mode === 'count' ? 'retail.stock.savedCount' : 'retail.stock.savedDamage', { name: row.name, qty }));
      }
      load();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const total = rows.reduce((sum, r) => sum + Number(r.stockValue || 0), 0);
  const titles = { count: 'retail.stock.countOf', damage: 'retail.stock.damageOf', reorder: 'retail.stock.reorderOf' };
  const labels = { count: 'retail.stock.counted', damage: 'retail.stock.damaged', reorder: 'retail.stock.level' };

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.stock.title')}</h1>
        {loadState === 'ready' && <strong data-testid="retail-stock-value">{t('retail.stock.value', { amount: formatMoney(total) })}</strong>}
      </div>
      <p className="pos-hint">{t('retail.stock.hint')}</p>
      <form role="search" className="d-flex flex-wrap align-items-center gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); setFilter((f) => ({ ...f, q: text.trim() })); }}>
        <label htmlFor="retail-stock-search" className="visually-hidden">{t('retail.stock.search')}</label>
        <input id="retail-stock-search" className="form-control w-auto" placeholder={t('retail.stock.search')} value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn btn-outline-secondary px-3">{t('retail.stock.searchButton')}</button>
        <div className="form-check ms-2">
          <input id="retail-stock-low" type="checkbox" className="form-check-input" checked={filter.low} onChange={(e) => setFilter((f) => ({ ...f, low: e.target.checked }))} />
          <label htmlFor="retail-stock-low" className="form-check-label">{t('retail.stock.lowOnly')}</label>
        </div>
      </form>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      {loadState === 'ready' && rows.length === 0 && <StateMessage kind="empty" message={t(filter.low ? 'retail.stock.noLow' : 'retail.stock.empty')} />}
      {loadState === 'ready' && rows.length > 0 && (
        <CardTable>
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>{t('retail.stock.product')}</th>
                <th className="text-end">{t('retail.stock.onHand')}</th>
                <th className="text-end">{t('retail.stock.reorderAt')}</th>
                <th className="text-end">{t('retail.stock.costValue')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.productId} data-testid={`retail-stock-${r.productId}`}>
                  <td>
                    {r.name}
                    {r.localName && <div className="small text-muted">{r.localName}</div>}
                  </td>
                  <td className={`text-end${Number(r.onHand) < 0 ? ' text-danger' : ''}`}>
                    {`${formatQty(r.onHand, r.unit)} ${unitName(r.unit)}`}
                    {r.low && <span className="badge text-bg-danger ms-2">{t('retail.stock.low')}</span>}
                  </td>
                  <td className="text-end">{r.reorderLevel == null ? <span className="text-muted">{t('retail.stock.noReorder')}</span> : formatQty(r.reorderLevel, r.unit)}</td>
                  <td className="text-end">{formatMoney(r.stockValue)}</td>
                  <td className="text-end text-nowrap">
                    <button type="button" className="btn btn-outline-primary btn-sm px-3 me-1" aria-label={t('retail.stock.countOf', { name: r.name })} onClick={() => open('count', r)}>{t('retail.stock.count')}</button>
                    <button type="button" className="btn btn-outline-danger btn-sm px-3 me-1" aria-label={t('retail.stock.damageOf', { name: r.name })} onClick={() => open('damage', r)}>{t('retail.stock.damage')}</button>
                    <button type="button" className="btn btn-outline-secondary btn-sm px-3 me-1" aria-label={t('retail.stock.reorderOf', { name: r.name })} onClick={() => open('reorder', r)}>{t('retail.stock.reorder')}</button>
                    <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.stock.movesOf', { name: r.name })} onClick={() => openMoves(r)}>{t('retail.stock.moves')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardTable>
      )}

      <FormDialog
        open={dialog !== null}
        title={dialog ? t(titles[dialog.mode], { name: dialog.row.name }) : ''}
        submitLabel={t('retail.stock.save')}
        busy={busy}
        error={error}
        onCancel={() => setDialog(null)}
        onSubmit={submit}
      >
        {dialog && (
          <div className="row g-3">
            <div className="col-12">
              <Field id="retail-stock-qty" label={t(labels[dialog.mode], { unit: unitName(dialog.row.unit) })} hint={dialog.mode === 'reorder' ? t('retail.stock.levelHint') : undefined}>
                <input id="retail-stock-qty" className="form-control" inputMode="decimal" autoFocus value={form.qty} onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))} />
              </Field>
              {damageMore(dialog, form.qty) && (
                <p className="text-warning-emphasis small mt-1 mb-0" data-testid="retail-damage-more">
                  {t('retail.stock.damageMore', { qty: `${formatQty(Math.max(0, Number(dialog.row.onHand)), dialog.row.unit)} ${unitName(dialog.row.unit)}` })}
                </p>
              )}
            </div>
            {dialog.mode !== 'reorder' && (
              <div className="col-12">
                <Field id="retail-stock-note" label={t(dialog.mode === 'damage' ? 'retail.stock.reason' : 'retail.stock.note')} hint={dialog.mode === 'damage' ? t('retail.stock.reasonHint') : undefined}>
                  <input id="retail-stock-note" className="form-control" maxLength={80} value={form.note}
                    onChange={(e) => { const note = e.target.value; setForm((f) => ({ ...f, note, reason: f.picked ? f.reason : guessReason(note) })); }} />
                </Field>
              </div>
            )}
            {dialog.mode === 'damage' && (
              <div className="col-12">
                <Field id="retail-stock-kind" label={t('retail.waste.kind')} hint={t('retail.waste.kindHint')}>
                  <select id="retail-stock-kind" className="form-select" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value, picked: true }))}>
                    {WASTE_REASONS.map((r) => <option key={r} value={r}>{t(`retail.waste.reason.${r}`)}</option>)}
                  </select>
                </Field>
              </div>
            )}
          </div>
        )}
      </FormDialog>

      <FormDialog
        open={moves !== null}
        size="wide"
        hideCancel
        title={moves ? t('retail.stock.movesOf', { name: moves.row.name }) : ''}
        submitLabel={t('retail.stock.close')}
        onCancel={() => setMoves(null)}
        onSubmit={() => setMoves(null)}
      >
        {moves?.state === 'loading' && <StateMessage kind="loading" />}
        {moves?.state === 'error' && <StateMessage kind="error" />}
        {moves?.state === 'ready' && moves.list.length === 0 && <StateMessage kind="empty" message={t('retail.stock.noMoves')} />}
        {moves?.state === 'ready' && moves.list.length > 0 && (
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>{t('retail.stock.when')}</th>
                  <th>{t('retail.stock.what')}</th>
                  <th className="text-end">{t('retail.stock.change')}</th>
                  <th>{t('retail.stock.note')}</th>
                  <th>{t('retail.stock.by')}</th>
                </tr>
              </thead>
              <tbody>
                {moves.list.map((m) => (
                  <tr key={m.id} data-testid={`retail-move-${m.id}`}>
                    <td className="text-nowrap">{parseServerDate(m.createdAt)?.toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td>{t(`retail.stock.kind.${m.kind}`)}</td>
                    <td className={`text-end${Number(m.quantity) < 0 ? ' text-danger' : ''}`}>{signed(m.quantity, moves.row.unit)}</td>
                    <td>{m.note}</td>
                    <td>{m.by ?? m.createdBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </FormDialog>
    </main>
  );
}
