import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import { formatMoney } from '../ui/format';
import { formatQty } from './RetailStockPage';
import RetailCounterReport from './RetailCounterReport';
import { gstCsvUrl, moneyRows, quickRange, rangeProblem, salesUrl } from './retailReports';

// RTL09b (Mahesh, 15 Dec 2026): grocery reports for the owner and manager. Pick the days (today first), then see the
// sales, the money that came in, GST by rate and by HSN (returns taken off, with a CSV for the accountant), the best
// sellers and what the stock on hand is worth. The numbers come from /api/retail/reports; nothing here changes a bill.

function Amounts({ rows, t }) {
  return (
    <table className="table table-sm mb-0">
      <tbody>
        {rows.map(([key, amount, id]) => (
          <tr key={key}>
            <th scope="row" className="fw-normal">{t(key)}</th>
            <td className="text-end" data-testid={id}>{formatMoney(amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TaxTable({ rows, withHsn, t }) {
  return (
    <div className="table-responsive">
      <table className="table table-sm">
        <thead>
          <tr>
            {withHsn && <th scope="col">{t('retail.reports.hsn')}</th>}
            <th scope="col" className="text-end">{t('retail.reports.rate')}</th>
            <th scope="col" className="text-end">{t('retail.reports.taxable')}</th>
            <th scope="col" className="text-end">{t('retail.receipt.cgst')}</th>
            <th scope="col" className="text-end">{t('retail.receipt.sgst')}</th>
            <th scope="col" className="text-end">{t('retail.reports.total')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.hsn ?? ''}-${row.rate}`}>
              {withHsn && <td>{row.hsn ?? t('retail.reports.noHsn')}</td>}
              <td className="text-end">{Number(row.rate)}%</td>
              <td className="text-end">{formatMoney(row.taxable)}</td>
              <td className="text-end">{formatMoney(row.cgst)}</td>
              <td className="text-end">{formatMoney(row.sgst)}</td>
              <td className="text-end">{formatMoney(row.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function RetailReportsPage() {
  const t = useT();
  const [range, setRange] = useState(() => quickRange('today'));
  const [businessToday, setBusinessToday] = useState(null);
  const [state, setState] = useState({ status: 'loading' });
  const [stock, setStock] = useState(null);

  // r = null asks the server for today's business day (the first load).
  const load = useCallback(async (r) => {
    if (r) {
      const problem = rangeProblem(r);
      if (problem) {
        setState({ status: 'error', messageKey: problem });
        return;
      }
    }
    setState({ status: 'loading' });
    try {
      const res = await fetch(salesUrl(r));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ status: 'error', message: data.message });
        return;
      }
      if (!r && data.from && data.to) {
        setRange({ from: data.from, to: data.to });
        setBusinessToday(data.to);
      }
      setState({ status: 'ready', report: data });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    void load(null);
    fetch('/api/retail/reports/stock-value')
      .then((res) => (res?.ok ? res.json() : null))
      .then((data) => setStock(data))
      .catch(() => setStock(null));
  }, [load]);

  const pick = (kind) => {
    const r = quickRange(kind, businessToday);
    setRange(r);
    void load(r);
  };

  const report = state.report;
  return (
    <main className="pos-page">
      <div className="pos-page-head"><h1>{t('retail.reports.title')}</h1></div>
      <form className="d-flex flex-wrap align-items-end gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); void load(range); }}>
        <div>
          <label htmlFor="retail-reports-from" className="form-label">{t('retail.reports.from')}</label>
          <input id="retail-reports-from" type="date" className="form-control" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        </div>
        <div>
          <label htmlFor="retail-reports-to" className="form-label">{t('retail.reports.to')}</label>
          <input id="retail-reports-to" type="date" className="form-control" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </div>
        <button type="submit" className="btn btn-primary px-4">{t('retail.reports.show')}</button>
        <button type="button" className="btn btn-outline-secondary" onClick={() => pick('today')}>{t('retail.reports.today')}</button>
        <button type="button" className="btn btn-outline-secondary" onClick={() => pick('week')}>{t('retail.reports.week')}</button>
        <button type="button" className="btn btn-outline-secondary" onClick={() => pick('month')}>{t('retail.reports.month')}</button>
      </form>

      {state.status === 'loading' && <StateMessage kind="loading" />}
      {state.status === 'error' && <StateMessage kind="error" message={state.messageKey ? t(state.messageKey) : state.message} onRetry={() => load(range)} />}
      {state.status === 'ready' && report && (
        <>
          <section className="mb-4" aria-labelledby="retail-reports-sales">
            <h2 id="retail-reports-sales" className="h5">{t('retail.reports.sales')}</h2>
            {report.bills === 0 && report.returnCount === 0 ? (
              <p className="text-muted" data-testid="retail-report-none">{t('retail.reports.none')}</p>
            ) : (
              <table className="table table-sm mb-0">
                <tbody>
                  <tr><th scope="row" className="fw-normal">{t('retail.reports.bills')}</th><td className="text-end" data-testid="retail-report-bills">{report.bills}</td></tr>
                  <tr><th scope="row" className="fw-normal">{t('retail.reports.billed')}</th><td className="text-end">{formatMoney(report.sales)}</td></tr>
                  {Number(report.discount) > 0 && <tr><th scope="row" className="fw-normal">{t('retail.reports.discount')}</th><td className="text-end">{formatMoney(report.discount)}</td></tr>}
                  <tr><th scope="row" className="fw-normal">{t('retail.reports.saving')}</th><td className="text-end">{formatMoney(report.saving)}</td></tr>
                  <tr><th scope="row" className="fw-normal">{t('retail.reports.returns', { count: report.returnCount })}</th><td className="text-end">{formatMoney(report.returns)}</td></tr>
                  <tr><th scope="row">{t('retail.reports.net')}</th><td className="text-end fw-bold" data-testid="retail-report-net">{formatMoney(report.netSales)}</td></tr>
                </tbody>
              </table>
            )}
          </section>

          <section className="mb-4" aria-labelledby="retail-reports-money">
            <h2 id="retail-reports-money" className="h5">{t('retail.reports.money')}</h2>
            <Amounts rows={moneyRows(report)} t={t} />
            <p className="pos-hint">{t('retail.reports.moneyHint')}</p>
          </section>

          <section className="mb-4" aria-labelledby="retail-reports-gst">
            <div className="d-flex flex-wrap align-items-center gap-2">
              <h2 id="retail-reports-gst" className="h5 mb-0">{t('retail.reports.gst')}</h2>
              <a className="btn btn-outline-primary btn-sm ms-auto" href={gstCsvUrl({ from: report.from, to: report.to })} download>{t('retail.reports.gstCsv')}</a>
            </div>
            {report.byRate.length === 0 ? <p className="text-muted mt-2">{t('retail.reports.noGst')}</p> : (
              <>
                <TaxTable rows={report.byRate} withHsn={false} t={t} />
                <h3 className="h6">{t('retail.reports.byHsn')}</h3>
                <TaxTable rows={report.byHsn} withHsn t={t} />
                <p className="pos-hint">{t('retail.reports.gstHint')}</p>
              </>
            )}
          </section>

          {report.topProducts.length > 0 && (
            <section className="mb-4" aria-labelledby="retail-reports-top">
              <h2 id="retail-reports-top" className="h5">{t('retail.reports.top')}</h2>
              <table className="table table-sm">
                <thead><tr><th scope="col">{t('retail.reports.product')}</th><th scope="col" className="text-end">{t('retail.reports.quantity')}</th><th scope="col" className="text-end">{t('retail.reports.amount')}</th></tr></thead>
                <tbody>
                  {report.topProducts.map((p) => (
                    <tr key={p.productId}><td>{p.name}</td><td className="text-end">{formatQty(p.quantity, p.unit)}</td><td className="text-end">{formatMoney(p.amount)}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {report.days.length > 1 && (
            <section className="mb-4" aria-labelledby="retail-reports-days">
              <h2 id="retail-reports-days" className="h5">{t('retail.reports.days')}</h2>
              <table className="table table-sm">
                <thead><tr><th scope="col">{t('retail.reports.day')}</th><th scope="col" className="text-end">{t('retail.reports.bills')}</th><th scope="col" className="text-end">{t('retail.reports.billed')}</th><th scope="col" className="text-end">{t('retail.reports.returned')}</th></tr></thead>
                <tbody>
                  {report.days.map((d) => (
                    <tr key={d.date}><td>{d.date}</td><td className="text-end">{d.bills}</td><td className="text-end">{formatMoney(d.sales)}</td><td className="text-end">{formatMoney(d.returns)}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* P6-02b (Mahesh, 15 Dec 2026): the same days by cashier, and what was taken off at the counter. */}
          <RetailCounterReport from={report.from} to={report.to} />
        </>
      )}

      {stock && (
        <section className="mb-4" aria-labelledby="retail-reports-stock">
          <h2 id="retail-reports-stock" className="h5">{t('retail.reports.stock')}</h2>
          <Amounts t={t} rows={[
            ['retail.reports.atCost', stock.costValue, 'retail-report-stock-cost'],
            ['retail.reports.atSelling', stock.sellingValue, 'retail-report-stock-selling'],
            ['retail.reports.atMrp', stock.mrpValue, 'retail-report-stock-mrp'],
          ]} />
          <p className="pos-hint">{t('retail.reports.stockCount', { count: stock.products })}</p>
          {stock.noCost > 0 && <p className="pos-hint" data-testid="retail-report-no-cost">{t('retail.reports.noCost', { count: stock.noCost })}</p>}
        </section>
      )}
    </main>
  );
}
