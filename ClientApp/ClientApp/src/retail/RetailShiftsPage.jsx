import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useAuth } from '../AuthContext';
import StateMessage from '../ui/StateMessage';
import FormDialog from '../ui/FormDialog';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import RetailShiftReport from './RetailShiftReport';
import RetailCashMove from './RetailCashMove';
import { printRetailReceipt } from './printReceipt';
import { DENOMINATIONS, differenceKey, differenceOf, openingOf, readCounts } from './retailShifts';
import './retail.css';

const KEEPERS = ['admin', 'manager'];
const when = (value) => parseServerDate(value)?.toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }) ?? '';

// P6-01b (Mahesh, 15 Dec 2026): the cashier's shift. Open it with the cash in the drawer, see the X report while it is
// open, and close it by counting notes and coins (Z report). The owner or manager also sees every shift with its
// difference, closes a shift a cashier left open, and decides whether cashiers must open a shift before taking payment.
export default function RetailShiftsPage() {
  const t = useT();
  const { showToast } = useToast();
  const auth = useAuth();
  const keeper = (auth?.user?.roles ?? []).some((r) => KEEPERS.includes(r));
  const [state, setState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [current, setCurrent] = useState(null);
  const [required, setRequired] = useState(false);
  const [lastZ, setLastZ] = useState(null);
  const [opening, setOpening] = useState('');
  const [openError, setOpenError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState([]);
  const [shopName, setShopName] = useState('');
  // The count dialog: { url, expected, name } of the shift being closed.
  const [closing, setClosing] = useState(null);
  const [count, setCount] = useState({});
  const [note, setNote] = useState('');
  const [closeError, setCloseError] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [settingBusy, setSettingBusy] = useState(false);
  // P6-02b: a cashier needs a manager PIN to take things off a bill (owner or manager decides).
  const [voidRule, setVoidRule] = useState(false);

  const loadRows = useCallback(async () => {
    if (!keeper) return;
    const res = await fetch('/api/retail/shifts').catch(() => null);
    if (res?.ok) setRows(await res.json());
    const settingsRes = await fetch('/api/retail/settings').catch(() => null);
    if (settingsRes?.ok) setVoidRule(Boolean((await settingsRes.json().catch(() => null))?.voidPinRequired));
  }, [keeper]);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/retail/shifts/current');
      if (res.status === 403) {
        const body = await res.json().catch(() => null);
        setBlocked((body && body.message) || '');
        setState('blocked');
        return;
      }
      if (!res.ok) throw new Error('load');
      const body = await res.json();
      setCurrent(body.shift ?? null);
      setRequired(Boolean(body.shiftsRequired));
      const storeRes = await fetch('/api/retail/store').catch(() => null);
      if (storeRes?.ok) setShopName((await storeRes.json())?.shopName ?? '');
      await loadRows();
      setState('ready');
    } catch {
      setState('error');
    }
  }, [loadRows]);

  useEffect(() => {
    load();
  }, [load]);

  const print = () => { printRetailReceipt({ showToast, t }); };

  const openShift = async (e) => {
    e.preventDefault();
    const result = openingOf(opening);
    if (result.error) {
      setOpenError(t(result.error));
      return;
    }
    setBusy(true);
    setOpenError('');
    try {
      const res = await send('/api/retail/shifts/open', 'POST', { openingCash: result.value });
      if (!res.ok) {
        const errors = await readErrors(res);
        setOpenError(errors.general || t('common.error'));
        if (res.status === 409) load();
        return;
      }
      setCurrent(await res.json());
      setLastZ(null);
      setOpening('');
      showToast(t('retail.shifts.opened'));
      loadRows();
    } catch {
      setOpenError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const startClose = (url, expected, name) => {
    setClosing({ url, expected: Number(expected), name });
    setCount({});
    setNote('');
    setCloseError(null);
  };

  const counted = readCounts(count);
  const difference = counted.error ? null : differenceOf(counted.total, closing?.expected ?? 0);

  const submitClose = async () => {
    if (counted.error) {
      setCloseError(t(counted.error, { value: counted.value }));
      return;
    }
    if (difference !== 0 && !note.trim()) {
      setCloseError(t('retail.shifts.noteNeeded'));
      return;
    }
    setBusy(true);
    try {
      const res = await send(closing.url, 'POST', { counts: counted.counts, note: note.trim() || null });
      if (!res.ok) {
        const errors = await readErrors(res);
        setCloseError(errors.general || t('common.error'));
        return;
      }
      const z = await res.json();
      const mine = closing.url === '/api/retail/shifts/current/close';
      setClosing(null);
      if (mine) {
        setCurrent(null);
        setLastZ(z);
      } else {
        setViewing(z);
      }
      showToast(t('retail.shifts.closed', { name: z.userName }));
      loadRows();
    } catch {
      setCloseError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const view = async (id) => {
    const res = await fetch(`/api/retail/shifts/${id}/report`).catch(() => null);
    if (res?.ok) setViewing(await res.json());
    else showToast(t('common.error'));
  };

  const closeOther = async (row) => {
    const res = await fetch(`/api/retail/shifts/${row.id}/report`).catch(() => null);
    if (!res?.ok) {
      showToast(t('common.error'));
      return;
    }
    const report = await res.json();
    startClose(`/api/retail/shifts/${row.id}/close`, report.expectedCash, row.userName);
  };

  const saveRequired = async (value) => {
    setSettingBusy(true);
    try {
      const res = await send('/api/retail/settings', 'PUT', { shiftsRequired: value });
      if (!res.ok) throw new Error('save');
      const saved = await res.json();
      setRequired(Boolean(saved.shiftsRequired));
      showToast(t(saved.shiftsRequired ? 'retail.shifts.requiredOn' : 'retail.shifts.requiredOff'));
    } catch {
      showToast(t('common.error'));
    } finally {
      setSettingBusy(false);
    }
  };

  const saveVoidRule = async (value) => {
    setSettingBusy(true);
    try {
      const res = await send('/api/retail/settings', 'PUT', { voidPinRequired: value });
      if (!res.ok) throw new Error('save');
      const saved = await res.json();
      setVoidRule(Boolean(saved.voidPinRequired));
      showToast(t(saved.voidPinRequired ? 'retail.voids.ruleOn' : 'retail.voids.ruleOff'));
    } catch {
      showToast(t('common.error'));
    } finally {
      setSettingBusy(false);
    }
  };

  if (state !== 'ready') {
    return (
      <main className="pos-page">
        <h1>{t('retail.shifts.title')}</h1>
        {state === 'loading' && <StateMessage kind="loading" />}
        {state === 'error' && <StateMessage kind="error" onRetry={load} />}
        {state === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      </main>
    );
  }

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.shifts.title')}</h1>
        <a className="btn btn-outline-secondary px-3" href="/retail/billing">{t('retail.shifts.toCounter')}</a>
      </div>

      <section className="pos-card p-3 mb-3" aria-label={t('retail.shifts.mine')}>
        <h2 className="h5">{t('retail.shifts.mine')}</h2>
        {current ? (
          <>
            <p className="mb-2" data-testid="retail-shift-state">{t('retail.shifts.openSince', { time: when(current.openedAt) })}</p>
            <RetailShiftReport report={current} shopName={shopName} />
            <div className="d-flex flex-wrap gap-2 mt-2">
              <RetailCashMove onSaved={setCurrent} />
              <button type="button" className="btn btn-outline-secondary px-3" onClick={print}>{t('retail.shifts.printX')}</button>
              <button type="button" className="btn btn-primary px-3" onClick={() => startClose('/api/retail/shifts/current/close', current.expectedCash, current.userName)}>
                {t('retail.shifts.close')}
              </button>
            </div>
          </>
        ) : (
          <>
            {lastZ && (
              <div className="mb-3">
                <p className="mb-2" data-testid="retail-shift-state">{t('retail.shifts.closedNow')}</p>
                <RetailShiftReport report={lastZ} shopName={shopName} />
                <button type="button" className="btn btn-outline-secondary px-3 mt-2" onClick={print}>{t('retail.shifts.printZ')}</button>
              </div>
            )}
            {!lastZ && <p className="mb-2" data-testid="retail-shift-state">{t(required ? 'retail.shifts.noneRequired' : 'retail.shifts.none')}</p>}
            <form className="d-flex flex-wrap gap-2 align-items-end" onSubmit={openShift} data-testid="retail-shift-open">
              <Field id="retail-shift-opening" label={t('retail.shifts.openingLabel')} error={openError || undefined}>
                <input id="retail-shift-opening" className="form-control" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} />
              </Field>
              <button type="submit" className="btn btn-primary px-3 mb-3" disabled={busy}>{t('retail.shifts.open')}</button>
            </form>
          </>
        )}
      </section>

      {keeper && (
        <section className="pos-card p-3 mb-3" aria-label={t('retail.shifts.all')}>
          <h2 className="h5">{t('retail.shifts.all')}</h2>
          <div className="form-check mb-3">
            <input id="retail-shift-required" type="checkbox" className="form-check-input" checked={required} disabled={settingBusy}
              onChange={(e) => saveRequired(e.target.checked)} />
            <label htmlFor="retail-shift-required" className="form-check-label">{t('retail.shifts.requiredLabel')}</label>
          </div>
          <div className="form-check mb-3">
            <input id="retail-void-rule" type="checkbox" className="form-check-input" checked={voidRule} disabled={settingBusy}
              onChange={(e) => saveVoidRule(e.target.checked)} />
            <label htmlFor="retail-void-rule" className="form-check-label">{t('retail.voids.ruleLabel')}</label>
          </div>
          {rows.length === 0 ? (
            <StateMessage kind="empty" message={t('retail.shifts.noRows')} />
          ) : (
            <div className="table-responsive">
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    <th>{t('retail.shifts.cashier')}</th>
                    <th>{t('retail.shifts.openedCol')}</th>
                    <th>{t('retail.shifts.closedCol')}</th>
                    <th className="text-end">{t('retail.shifts.expected')}</th>
                    <th className="text-end">{t('retail.shifts.counted')}</th>
                    <th className="text-end">{t('retail.shifts.difference')}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const diff = r.difference == null ? null : Number(r.difference);
                    return (
                      <tr key={r.id} data-testid={`retail-shift-row-${r.id}`}>
                        <td>{r.userName}</td>
                        <td className="text-nowrap">{when(r.openedAt)}</td>
                        <td className="text-nowrap">{r.closedAt ? when(r.closedAt) : <span className="badge text-bg-info">{t('retail.shifts.stillOpen')}</span>}</td>
                        <td className="text-end">{r.expectedCash == null ? '' : formatMoney(r.expectedCash)}</td>
                        <td className="text-end">{r.countedCash == null ? '' : formatMoney(r.countedCash)}</td>
                        <td className={`text-end ${diff < 0 ? 'text-danger fw-semibold' : ''}`}>
                          {diff == null ? '' : `${t(differenceKey(diff))} ${formatMoney(Math.abs(diff))}`}
                        </td>
                        <td className="text-end text-nowrap">
                          <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('retail.shifts.reportOf', { name: r.userName })} onClick={() => view(r.id)}>
                            {t('retail.shifts.report')}
                          </button>
                          {!r.closedAt && (
                            <button type="button" className="btn btn-outline-primary btn-sm px-3 ms-2" aria-label={t('retail.shifts.closeOf', { name: r.userName })} onClick={() => closeOther(r)}>
                              {t('retail.shifts.closeShort')}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <FormDialog
        open={closing !== null}
        title={t('retail.shifts.countTitle', { name: closing?.name ?? '' })}
        submitLabel={t('retail.shifts.close')}
        busy={busy}
        error={closeError}
        onCancel={() => setClosing(null)}
        onSubmit={submitClose}
      >
        <p className="pos-hint">{t('retail.shifts.countHint')}</p>
        <div className="row g-2">
          {DENOMINATIONS.map((value) => (
            <div className="col-4" key={value}>
              <Field id={`retail-count-${value}`} label={t('retail.shifts.piecesOf', { value })}>
                <input id={`retail-count-${value}`} className="form-control" inputMode="numeric" value={count[value] ?? ''}
                  onChange={(e) => setCount((c) => ({ ...c, [value]: e.target.value }))} />
              </Field>
            </div>
          ))}
        </div>
        <p className="mt-2 mb-2" data-testid="retail-count-check">
          {counted.error
            ? t(counted.error, { value: counted.value })
            : t('retail.shifts.countLine', {
              counted: formatMoney(counted.total),
              expected: formatMoney(closing?.expected ?? 0),
              state: `${t(differenceKey(difference))}${difference === 0 ? '' : ` ${formatMoney(Math.abs(difference))}`}`,
            })}
        </p>
        <Field id="retail-count-note" label={t('retail.shifts.noteLabel')} hint={t('retail.shifts.noteHint')}>
          <input id="retail-count-note" className="form-control" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </FormDialog>

      <FormDialog
        open={viewing !== null}
        title={t('retail.shifts.reportTitle', { name: viewing?.userName ?? '' })}
        submitLabel={t('retail.shifts.print')}
        onCancel={() => setViewing(null)}
        onSubmit={print}
      >
        <RetailShiftReport report={viewing} shopName={shopName} />
      </FormDialog>
    </main>
  );
}
