import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useAuth } from '../AuthContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import FormDialog from '../ui/FormDialog';
import CardTable from '../ui/CardTable';
import CameraScan, { cameraIsOpen } from './CameraScan';
import { formatQty, quantityOf } from './RetailStockPage';
import { scanBody, signedQty, takeTitle, sortLines } from './retailStockTake';

// P7-02b (Mahesh, 15 Dec 2026): stock take with a handheld scanner or a phone. The owner or manager starts a take of all
// products or one category; everyone scans (the scan box keeps the cursor, so a scanner can fire code after code). Cashiers
// count blind: they see what they counted, not the stock on hand. The owner or manager checks the differences and posts.
const KEEPERS = ['admin', 'manager'];
const showDate = (value) => parseServerDate(value)?.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) ?? '';

export default function RetailStockTakePage() {
  const t = useT();
  const { showToast } = useToast();
  const auth = useAuth();
  const keeper = (auth?.user?.roles ?? []).some((r) => KEEPERS.includes(r));
  const scanRef = useRef(null);
  const [take, setTake] = useState(null);
  const [history, setHistory] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [start, setStart] = useState({ category: '', note: '' });
  const [code, setCode] = useState('');
  const [quantity, setQuantity] = useState('');
  const [last, setLast] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(null);
  const [editing, setEditing] = useState(null);
  const [posting, setPosting] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/retail/stock-takes/current');
      if (!res.ok) throw new Error('load');
      setTake(res.status === 204 ? null : await res.json());
      if (keeper) {
        const list = await fetch('/api/retail/stock-takes');
        if (list.ok) setHistory(await list.json());
      }
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, [keeper]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (take?.status === 'open') scanRef.current?.focus();
  }, [take?.id, take?.status]);

  const focusScan = () => setTimeout(() => { if (!cameraIsOpen()) scanRef.current?.focus(); }, 0);

  const startTake = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await send('/api/retail/stock-takes', 'POST', { category: start.category.trim() || null, note: start.note.trim() || null });
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      const opened = await res.json();
      setTake(opened);
      setStart({ category: '', note: '' });
      setLast(null);
      showToast(t('retail.take.started', { title: takeTitle(opened, t) }));
      focusScan();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    const res = await fetch('/api/retail/stock-takes/current').catch(() => null);
    if (res?.ok) setTake(res.status === 204 ? null : await res.json());
  };

  const lastText = last ? t('retail.take.lastScan', {
    name: last.name, added: signedQty(last.added, last.unit), counted: formatQty(last.counted, last.unit),
  }) : '';

  const addScan = (e) => {
    e.preventDefault();
    return saveScan(code);
  };

  const saveScan = async (scanned) => {
    if (busy) return;
    const result = scanBody(scanned, quantity);
    if (result.error) {
      setError(t(result.error));
      focusScan();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await send(`/api/retail/stock-takes/${take.id}/scan`, 'POST', result.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      setLast(await res.json());
      setCode('');
      setQuantity('');
      await refresh();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
      focusScan();
    }
  };

  const undo = async () => {
    if (!last || busy) return;
    setBusy(true);
    try {
      const res = await send(`/api/retail/stock-takes/${take.id}/counts/${last.countId}`, 'DELETE');
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      const undone = await res.json();
      showToast(t('retail.take.undone', { name: undone.name, counted: formatQty(undone.counted, undone.unit) }));
      setLast(null);
      await refresh();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
      focusScan();
    }
  };

  const saveCount = async () => {
    const result = quantityOf(editing.text, editing.line.unit, { allowZero: true });
    if (result.error) {
      setEditing((d) => ({ ...d, error: t(result.error) }));
      return;
    }
    setBusy(true);
    try {
      const res = await send(`/api/retail/stock-takes/${take.id}/products/${editing.line.productId}`, 'PUT', { counted: result.value });
      if (!res.ok) {
        const errors = await readErrors(res);
        setEditing((d) => ({ ...d, error: errors.general || t('common.error') }));
        return;
      }
      setEditing(null);
      setLast(null);
      await refresh();
    } catch {
      setEditing((d) => ({ ...d, error: t('pos.networkError') }));
    } finally {
      setBusy(false);
    }
  };

  const showMissing = async () => {
    const res = await fetch(`/api/retail/stock-takes/${take.id}/missing`).catch(() => null);
    if (res?.ok) setMissing(await res.json());
    else setError(t('common.error'));
  };

  const postTake = async () => {
    setBusy(true);
    try {
      const res = await send(`/api/retail/stock-takes/${take.id}/post`, 'POST', { zeroUncounted: posting.zero });
      if (!res.ok) {
        const errors = await readErrors(res);
        setPosting((p) => ({ ...p, error: errors.general || t('common.error') }));
        return;
      }
      const done = await res.json();
      showToast(t('retail.take.posted', {
        title: takeTitle(done, t), count: done.counted, short: formatMoney(done.shortValue), extra: formatMoney(done.extraValue),
      }));
      setPosting(null);
      setMissing(null);
      setLast(null);
      await load();
    } catch {
      setPosting((p) => ({ ...p, error: t('pos.networkError') }));
    } finally {
      setBusy(false);
    }
  };

  const cancelTake = async () => {
    setBusy(true);
    try {
      const res = await send(`/api/retail/stock-takes/${take.id}/cancel`, 'POST');
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('common.error'));
        return;
      }
      showToast(t('retail.take.cancelled', { title: takeTitle(take, t) }));
      setCancelling(false);
      setMissing(null);
      setLast(null);
      await load();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  if (loadState === 'loading') return <main className="pos-page"><StateMessage kind="loading" /></main>;
  if (loadState === 'error') return <main className="pos-page"><StateMessage kind="error" onRetry={load} /></main>;

  if (!take) {
    return (
      <main className="pos-page">
        <div className="pos-page-head"><h1 className="mb-0">{t('nav.retailStockTake')}</h1></div>
        {!keeper && <StateMessage kind="empty" message={t('retail.take.noneOpen')} />}
        {keeper && (
          <form className="pos-card p-3 mb-3" onSubmit={startTake}>
            <p className="pos-hint">{t('retail.take.startHint')}</p>
            <div className="row g-3">
              <div className="col-md-4">
                <Field id="stock-take-category" label={t('retail.take.category')} hint={t('retail.take.categoryHint')}>
                  <input id="stock-take-category" className="form-control" maxLength={60} value={start.category}
                    onChange={(e) => setStart((s) => ({ ...s, category: e.target.value }))} />
                </Field>
              </div>
              <div className="col-md-5">
                <Field id="stock-take-note" label={t('retail.take.note')}>
                  <input id="stock-take-note" className="form-control" maxLength={80} value={start.note}
                    onChange={(e) => setStart((s) => ({ ...s, note: e.target.value }))} />
                </Field>
              </div>
              <div className="col-md-3 d-flex align-items-end">
                <button type="submit" className="btn btn-primary w-100" disabled={busy}>{t('retail.take.start')}</button>
              </div>
            </div>
            {error && <div className="alert alert-danger mt-3 mb-0" role="alert">{error}</div>}
          </form>
        )}
        {keeper && history.length > 0 && (
          <CardTable>
            <table className="table mb-0">
              <caption className="px-3">{t('retail.take.history')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('retail.take.number')}</th>
                  <th scope="col">{t('retail.take.when')}</th>
                  <th scope="col">{t('retail.take.category')}</th>
                  <th scope="col">{t('retail.take.status')}</th>
                  <th scope="col" className="text-end">{t('retail.take.products')}</th>
                  <th scope="col" className="text-end">{t('retail.take.short')}</th>
                  <th scope="col" className="text-end">{t('retail.take.extra')}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} data-testid={`retail-take-${h.id}`}>
                    <td>{h.number}</td>
                    <td>{showDate(h.postedAt ?? h.createdAt)}</td>
                    <td>{h.category ?? t('retail.take.allProducts')}</td>
                    <td>{t(`retail.take.state.${h.status}`)}</td>
                    <td className="text-end">{h.status === 'posted' ? h.products : ''}</td>
                    <td className="text-end">{h.status === 'posted' ? formatMoney(h.shortValue) : ''}</td>
                    <td className="text-end">{h.status === 'posted' ? formatMoney(h.extraValue) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardTable>
        )}
      </main>
    );
  }

  const lines = keeper ? sortLines(take.lines) : take.lines;
  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex flex-wrap align-items-center gap-2">
        <h1 className="mb-0 me-auto">{takeTitle(take, t)}</h1>
        <button type="button" className="btn btn-outline-secondary px-3" onClick={refresh}>{t('retail.take.refresh')}</button>
        {keeper && <button type="button" className="btn btn-primary px-3" onClick={() => setPosting({ zero: false, error: '' })}>{t('retail.take.post')}</button>}
        {keeper && <button type="button" className="btn btn-outline-danger px-3" onClick={() => setCancelling(true)}>{t('retail.take.cancel')}</button>}
      </div>
      {take.note && <p className="pos-hint">{take.note}</p>}

      <form className="pos-card p-3 mb-3" onSubmit={addScan}>
        <div className="row g-3 align-items-end">
          <div className="col-md-6">
            <Field id="stock-take-scan" label={t('retail.take.scan')} hint={t('retail.take.scanHint')}>
              <div className="d-flex gap-2">
                <input id="stock-take-scan" ref={scanRef} className="form-control form-control-lg" autoComplete="off"
                  value={code} onChange={(e) => setCode(e.target.value)} />
                <CameraScan onScan={saveScan} note={error || lastText} />
              </div>
            </Field>
          </div>
          <div className="col-6 col-md-3">
            <Field id="stock-take-qty" label={t('retail.take.quantity')}>
              <input id="stock-take-qty" className="form-control form-control-lg" inputMode="decimal" value={quantity}
                onChange={(e) => setQuantity(e.target.value)} />
            </Field>
          </div>
          <div className="col-6 col-md-3">
            <button type="submit" className="btn btn-primary btn-lg w-100" disabled={busy}>{t('retail.take.add')}</button>
          </div>
        </div>
        {error && <div className="alert alert-danger mt-3 mb-0" role="alert">{error}</div>}
        {last && (
          <div className="d-flex align-items-center gap-2 mt-3" data-testid="retail-take-last" role="status">
            <span className="me-auto">{lastText}</span>
            <button type="button" className="btn btn-outline-secondary" onClick={undo} disabled={busy}>{t('retail.take.undo')}</button>
          </div>
        )}
      </form>

      <p data-testid="retail-take-summary">
        {t('retail.take.summary', { counted: take.counted, left: take.notCounted })}
        {keeper && ` ${t('retail.take.values', { more: take.more, less: take.less, short: formatMoney(take.shortValue), extra: formatMoney(take.extraValue) })}`}
      </p>
      {keeper && take.notCounted > 0 && (
        <button type="button" className="btn btn-link px-0 mb-2" onClick={showMissing}>{t('retail.take.showMissing')}</button>
      )}
      {missing && (
        <div className="pos-card p-3 mb-3" data-testid="retail-take-missing">
          <h2 className="h6">{t('retail.take.missingTitle')}</h2>
          {missing.length === 0 ? <p className="mb-0">{t('retail.take.noneMissing')}</p> : (
            <ul className="mb-0">
              {missing.map((m) => (
                <li key={m.productId}>{m.name}{m.onHand != null ? ` (${t('retail.take.inStock', { quantity: formatQty(m.onHand, m.unit), unit: m.unit })})` : ''}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {lines.length === 0 ? <StateMessage kind="empty" message={t('retail.take.nothingYet')} /> : (
        <CardTable>
          <table className="table mb-0">
            <thead>
              <tr>
                <th scope="col">{t('retail.take.product')}</th>
                <th scope="col" className="text-end">{t('retail.take.counted')}</th>
                {keeper && <th scope="col" className="text-end">{t('retail.take.before')}</th>}
                {keeper && <th scope="col" className="text-end">{t('retail.take.difference')}</th>}
                {keeper && <th scope="col" className="text-end">{t('retail.take.value')}</th>}
                <th scope="col"><span className="visually-hidden">{t('retail.take.change')}</span></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.productId} data-testid={`retail-take-line-${l.productId}`} className={keeper && Number(l.difference) !== 0 ? 'table-warning' : undefined}>
                  <td>{l.name}{l.localName ? <div className="pos-hint mb-0">{l.localName}</div> : null}</td>
                  <td className="text-end">{formatQty(l.counted, l.unit)} {l.unit}</td>
                  {keeper && <td className="text-end">{formatQty(l.before, l.unit)}</td>}
                  {keeper && <td className="text-end">{signedQty(l.difference, l.unit)}</td>}
                  {keeper && <td className="text-end">{l.value == null ? '' : formatMoney(l.value)}</td>}
                  <td className="text-end">
                    <button type="button" className="btn btn-outline-secondary btn-sm" aria-label={t('retail.take.changeOf', { name: l.name })}
                      onClick={() => setEditing({ line: l, text: String(l.counted), error: '' })}>{t('retail.take.change')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardTable>
      )}

      <FormDialog open={!!editing} title={editing ? t('retail.take.changeTitle', { name: editing.line.name }) : ''} submitLabel={t('retail.take.saveCount')}
        busy={busy} error={editing?.error} onCancel={() => setEditing(null)} onSubmit={saveCount}>
        {editing && (
          <Field id="stock-take-count" label={t('retail.take.countedOf', { name: editing.line.name, unit: editing.line.unit })} hint={t('retail.take.countHint')}>
            <input id="stock-take-count" className="form-control" inputMode="decimal" value={editing.text}
              onChange={(e) => setEditing((d) => ({ ...d, text: e.target.value }))} />
          </Field>
        )}
      </FormDialog>

      <FormDialog open={!!posting} title={t('retail.take.postTitle', { title: takeTitle(take, t) })} submitLabel={t('retail.take.post')}
        busy={busy} error={posting?.error} onCancel={() => setPosting(null)} onSubmit={postTake}>
        {posting && (
          <>
            <p>{t('retail.take.postText', { counted: take.counted })}</p>
            {take.notCounted > 0 && (
              <div className="form-check">
                <input id="stock-take-zero" type="checkbox" className="form-check-input" checked={posting.zero}
                  onChange={(e) => setPosting((p) => ({ ...p, zero: e.target.checked }))} />
                <label htmlFor="stock-take-zero" className="form-check-label">{t('retail.take.zero', { count: take.notCounted })}</label>
              </div>
            )}
          </>
        )}
      </FormDialog>

      <FormDialog open={cancelling} title={t('retail.take.cancelTitle', { title: takeTitle(take, t) })} submitLabel={t('retail.take.cancel')}
        busy={busy} onCancel={() => setCancelling(false)} onSubmit={cancelTake}>
        <p className="mb-0">{t('retail.take.cancelText')}</p>
      </FormDialog>
    </main>
  );
}
