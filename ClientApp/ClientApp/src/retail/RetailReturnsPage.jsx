import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney, parseServerDate } from '../ui/format';
import CardTable from '../ui/CardTable';
import { formatQty, quantityOf } from './RetailStockPage';
import RetailCreditNote from './RetailCreditNote';
import { creditNoteUrl, creditNotesCsvUrl } from './retailCreditNotes';
import { quickRange, rangeProblem } from './retailReports';

// RTL08c (Mahesh, 15 Dec 2026): the owner or manager takes goods back from a paid grocery bill. Find the bill by its
// number, type what came back on each line, say why, and choose how the money goes back: cash, UPI (only when the bill
// had UPI left) or the customer's khata (only for a khata bill). The server works out the exact amount.
export const REFUNDS = ['cash', 'upi', 'khata'];

// Which ways the money can go back for this bill: cash always, UPI and khata only while some is left.
export function refundsFor(bill) {
  return REFUNDS.filter((r) => r === 'cash' || (r === 'upi' && bill.upiLeft > 0) || (r === 'khata' && (bill.khataLeft ?? 0) > 0));
}

// About how much one line gives back: the line's paid amount in proportion; the server rounds the last paisa.
export function lineBack(line, quantity) {
  if (!line.quantity) return 0;
  return Math.round((line.net * quantity / line.quantity) * 100) / 100;
}

// GAP02b (Mahesh, 15 Dec 2026): bill numbers start again every April, and the receipt prints INV/26-27/5. Read what was
// typed: "5" (this year's bill 5), "26-27/5" or "INV/26-27/5". Gives { number, year } (year null for this year), or null.
export function readBillNumber(text) {
  const m = /^(?:[A-Za-z0-9]{1,3}\/)?(?:(\d{2})-(\d{2})\/)?(\d{1,9})$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const number = Number(m[3]);
  if (number < 1) return null;
  if (m[1] === undefined) return { number, year: null };
  const first = Number(m[1]);
  if ((first + 1) % 100 !== Number(m[2])) return null;
  return { number, year: 2000 + first };
}

// The address of a bill for returns: ?year= only for a bill from another year.
export function billUrl(number, year) {
  return `/api/retail/returns/bill/${number}${year ? `?year=${year}` : ''}`;
}

// The body for POST /api/retail/returns/bill/{number}, or { error, vars } with the key of the first problem.
export function returnBody(bill, typed, refund, reason) {
  const why = String(reason ?? '').trim();
  if (!why) return { error: 'retail.returns.reasonNeeded' };
  if (why.length > 80) return { error: 'retail.returns.reasonLong' };
  if (!refundsFor(bill).includes(refund)) return { error: 'retail.returns.pickRefund' };
  const lines = [];
  for (const line of bill.lines) {
    const text = String(typed[line.position] ?? '').trim();
    if (text === '') continue;
    const vars = { line: line.position, name: line.name };
    const qty = quantityOf(text, line.unit, { allowZero: true });
    if (qty.error) return { error: qty.error, vars };
    if (qty.value === 0) continue;
    if (qty.value > line.left) return { error: 'retail.returns.tooMany', vars: { ...vars, left: formatQty(line.left, line.unit) } };
    lines.push({ position: line.position, quantity: qty.value });
  }
  if (lines.length === 0) return { error: 'retail.returns.noLines' };
  return { body: { lines, refund, reason: why } };
}

const showDate = (value) => parseServerDate(value)?.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) ?? '';

export default function RetailReturnsPage() {
  const t = useT();
  const { showToast } = useToast();
  const [rows, setRows] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [taking, setTaking] = useState(false);
  const [number, setNumber] = useState('');
  const [bill, setBill] = useState(null);
  const [finding, setFinding] = useState('');
  const [typed, setTyped] = useState({});
  const [refund, setRefund] = useState('cash');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // P7-05b (Mahesh, 15 Dec 2026): every return is a credit note to open and print, and the accountant gets a CSV of them.
  const [note, setNote] = useState(null);
  const [store, setStore] = useState(null);
  const [noteError, setNoteError] = useState('');
  const [csvRange, setCsvRange] = useState(() => quickRange('month'));

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/retail/returns');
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

  const start = () => {
    setNumber('');
    setBill(null);
    setFinding('');
    setTaking(true);
  };

  const find = async (e) => {
    e.preventDefault();
    setError('');
    const n = readBillNumber(number);
    if (!n) {
      setFinding(t('retail.returns.numberOnly'));
      return;
    }
    setFinding('');
    setBill(null);
    try {
      const res = await fetch(billUrl(n.number, n.year));
      if (res.status === 404) {
        const body = await res.json().catch(() => null);
        setFinding((body && body.message) || t('retail.returns.notFound'));
        return;
      }
      if (!res.ok) throw new Error('find');
      const found = await res.json();
      setBill(found);
      setTyped({});
      setRefund('cash');
      setReason('');
    } catch {
      setFinding(t('retail.returns.findFailed'));
    }
  };

  const save = async (e) => {
    e.preventDefault();
    const built = returnBody(bill, typed, refund, reason);
    if (built.error) {
      const text = t(built.error, built.vars);
      setError(built.error.startsWith('retail.stock.') ? t('retail.returns.onLine', { name: built.vars.name, problem: text }) : text);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await send(billUrl(bill.number, bill.year), 'POST', built.body);
      if (!res.ok) {
        const errors = await readErrors(res);
        setError(errors.general || t('retail.returns.saveFailed'));
        return;
      }
      const done = await res.json();
      showToast(t(`retail.returns.saved.${done.refund}`, { number: done.saleNumber, amount: formatMoney(done.amount) }));
      setTaking(false);
      await load();
    } catch {
      setError(t('retail.returns.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const openNote = async (row) => {
    setNoteError('');
    try {
      const res = await fetch(creditNoteUrl(row.id));
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setNoteError((body && body.message) || t('retail.cn.openFailed'));
        return;
      }
      setNote(await res.json());
      try {
        const shop = await fetch('/api/retail/store');
        setStore(shop.ok ? await shop.json() : null);
      } catch {
        setStore(null);
      }
    } catch {
      setNoteError(t('retail.cn.openFailed'));
    }
  };

  const printNote = () => {
    document.body.classList.add('retail-printing');
    try {
      window.print();
    } finally {
      document.body.classList.remove('retail-printing');
    }
  };

  const csvProblem = rangeProblem(csvRange);

  if (note) {
    return (
      <main className="pos-page">
        <div className="pos-page-head d-flex align-items-center gap-2">
          <h1 className="mb-0 me-auto">{t('retail.cn.title')}</h1>
          <button type="button" className="btn btn-primary px-3" onClick={printNote}>{t('retail.cn.print')}</button>
          <button type="button" className="btn btn-outline-secondary px-3" onClick={() => setNote(null)}>{t('retail.returns.back')}</button>
        </div>
        <RetailCreditNote note={note} store={store} />
      </main>
    );
  }

  if (taking) {
    const ways = bill ? refundsFor(bill) : [];
    const about = bill
      ? bill.lines.reduce((sum, l) => {
        const qty = quantityOf(typed[l.position], l.unit, { allowZero: true });
        return qty.error || qty.value > l.left ? sum : sum + lineBack(l, qty.value);
      }, 0)
      : 0;
    return (
      <main className="pos-page">
        <div className="pos-page-head d-flex align-items-center gap-2">
          <h1 className="mb-0 me-auto">{t('retail.returns.newTitle')}</h1>
          <button type="button" className="btn btn-outline-secondary px-3" onClick={() => setTaking(false)}>{t('retail.returns.back')}</button>
        </div>
        <form className="d-flex flex-wrap align-items-end gap-2 mb-2" onSubmit={find}>
          <div>
            <label htmlFor="retail-return-number" className="form-label">{t('retail.returns.billNumber')}</label>
            <input id="retail-return-number" className="form-control" autoFocus autoComplete="off" value={number} onChange={(e) => setNumber(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-outline-primary px-3">{t('retail.returns.find')}</button>
        </form>
        <p className="pos-hint">{t('retail.returns.findHint')}</p>
        {finding && <p className="text-danger" role="status">{finding}</p>}
        {bill && (
          <form onSubmit={save}>
            <p className="mb-2" data-testid="retail-return-bill">
              {t('retail.returns.billLine', { number: bill.billNo ?? bill.number, date: showDate(bill.paidAt), total: formatMoney(bill.total) })}
            </p>
            <CardTable className="mb-3">
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    <th>{t('retail.returns.product')}</th>
                    <th className="text-end">{t('retail.returns.sold')}</th>
                    <th className="text-end">{t('retail.returns.already')}</th>
                    <th>{t('retail.returns.cameBack')}</th>
                  </tr>
                </thead>
                <tbody>
                  {bill.lines.map((l) => (
                    <tr key={l.position} data-testid={`retail-return-line-${l.position}`}>
                      <td>{l.name}<div className="small text-muted">{t(`retail.unit.${l.unit}`)}</div></td>
                      <td className="text-end">{formatQty(l.quantity, l.unit)}</td>
                      <td className="text-end">{formatQty(l.returned, l.unit)}</td>
                      <td>
                        {l.left > 0
                          ? <input className="form-control form-control-sm" inputMode="decimal" aria-label={t('retail.returns.qtyOf', { name: l.name })} value={typed[l.position] ?? ''} onChange={(e) => setTyped((c) => ({ ...c, [l.position]: e.target.value }))} />
                          : <span className="text-muted">{t('retail.returns.allBack')}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardTable>
            <div className="row g-3 mb-3">
              <div className="col-md-6">
                <Field id="retail-return-reason" label={t('retail.returns.reason')}>
                  <input id="retail-return-reason" className="form-control" maxLength={80} placeholder={t('retail.returns.reasonHint')} value={reason} onChange={(e) => setReason(e.target.value)} />
                </Field>
              </div>
              <fieldset className="col-md-6">
                <legend className="form-label fs-6">{t('retail.returns.how')}</legend>
                {ways.map((r) => (
                  <div key={r} className="form-check form-check-inline">
                    <input id={`retail-return-refund-${r}`} className="form-check-input" type="radio" name="retail-return-refund" checked={refund === r} onChange={() => setRefund(r)} />
                    <label htmlFor={`retail-return-refund-${r}`} className="form-check-label">{t(`retail.returns.refund.${r}`)}</label>
                  </div>
                ))}
                {bill.upiLeft > 0 && <div className="small text-muted">{t('retail.returns.upiLeft', { amount: formatMoney(bill.upiLeft) })}</div>}
                {(bill.khataLeft ?? 0) > 0 && <div className="small text-muted">{t('retail.returns.khataLeft', { amount: formatMoney(bill.khataLeft) })}</div>}
              </fieldset>
            </div>
            <div className="d-flex flex-wrap align-items-center gap-3">
              <strong className="me-auto" data-testid="retail-return-about">{t('retail.returns.about', { amount: formatMoney(about) })}</strong>
              <button type="submit" className="btn btn-primary px-4" disabled={busy}>{t('retail.returns.save')}</button>
            </div>
            {error && <p className="text-danger mt-2 mb-0" role="alert">{error}</p>}
          </form>
        )}
      </main>
    );
  }

  return (
    <main className="pos-page">
      <div className="pos-page-head d-flex align-items-center gap-2">
        <h1 className="mb-0 me-auto">{t('retail.returns.title')}</h1>
        {loadState === 'ready' && <button type="button" className="btn btn-primary px-3" onClick={start}>{t('retail.returns.add')}</button>}
      </div>
      <p className="pos-hint">{t('retail.returns.hint')}</p>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
      {loadState === 'ready' && (
        <form className="d-flex flex-wrap align-items-end gap-2 mb-3" aria-label={t('retail.cn.csvTitle')} onSubmit={(e) => e.preventDefault()}>
          <div>
            <label htmlFor="retail-cn-from" className="form-label">{t('retail.cn.from')}</label>
            <input id="retail-cn-from" type="date" className="form-control" value={csvRange.from} onChange={(e) => setCsvRange((r) => ({ ...r, from: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="retail-cn-to" className="form-label">{t('retail.cn.to')}</label>
            <input id="retail-cn-to" type="date" className="form-control" value={csvRange.to} onChange={(e) => setCsvRange((r) => ({ ...r, to: e.target.value }))} />
          </div>
          {csvProblem
            ? <button type="button" className="btn btn-outline-primary px-3" disabled>{t('retail.cn.csv')}</button>
            : <a className="btn btn-outline-primary px-3" href={creditNotesCsvUrl(csvRange)} download>{t('retail.cn.csv')}</a>}
          {csvProblem && <p className="text-danger mb-0 w-100" role="status">{t(csvProblem)}</p>}
        </form>
      )}
      {noteError && <p className="text-danger" role="alert">{noteError}</p>}
      {loadState === 'ready' && rows.length === 0 && <StateMessage kind="empty" message={t('retail.returns.empty')} />}
      {loadState === 'ready' && rows.length > 0 && (
        <CardTable>
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>{t('retail.returns.when')}</th>
                <th>{t('retail.returns.bill')}</th>
                <th>{t('retail.returns.reason')}</th>
                <th>{t('retail.returns.how')}</th>
                <th className="text-end">{t('retail.returns.amount')}</th>
                <th>{t('retail.cn.column')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-testid={`retail-return-${r.id}`}>
                  <td className="text-nowrap">{showDate(r.createdAt)}</td>
                  <td>{t('retail.returns.billNo', { number: r.saleNumber, count: r.lineCount })}</td>
                  <td>{r.reason}</td>
                  <td>{t(`retail.returns.refund.${r.refund}`)}</td>
                  <td className="text-end">{formatMoney(r.amount)}</td>
                  <td>
                    {r.creditNoteNo
                      ? <button type="button" className="btn btn-link p-0" aria-label={t('retail.cn.open', { number: r.creditNoteNo })} onClick={() => openNote(r)}>{r.creditNoteNo}</button>
                      : <span className="text-muted">{t('retail.cn.none')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardTable>
      )}
    </main>
  );
}
