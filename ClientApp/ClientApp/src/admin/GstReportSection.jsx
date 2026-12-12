import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import ReportTable from './ReportTable';

// GST1b2: GST of the days the sales report shows (GET /api/reports/gst, GST1b1) and the GSTR-1 downloads of a month.
// Owner and manager only (the Reports page route). Read-only. The month must be YYYY-MM; the JSON needs the outlet GSTIN.
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function Figure({ label, value }) {
  return <div><div className="pos-hint">{label}</div><div className="h4 mb-0">{value}</div></div>;
}

function Download({ href, label }) {
  if (!href) return <button type="button" className="btn btn-outline-primary" disabled>{label}</button>;
  return <a className="btn btn-outline-primary" href={href} download>{label}</a>;
}

export default function GstReportSection({ from, to }) {
  const t = useT();
  const [state, setState] = useState({ status: 'loading' });
  const [month, setMonth] = useState(to.slice(0, 7));

  useEffect(() => {
    let live = true;
    async function load() {
      setState({ status: 'loading' });
      try {
        const res = await fetch(`/api/reports/gst?from=${from}&to=${to}`);
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (res.ok && Array.isArray(data.byRate)) setState({ status: 'ready', report: data });
        else setState({ status: 'error', message: data.message });
      } catch {
        if (live) setState({ status: 'error' });
      }
    }
    void load();
    return () => { live = false; };
  }, [from, to]);

  const n = (v) => formatMoney(v);
  const report = state.status === 'ready' ? state.report : null;
  const monthOk = MONTH.test(month);
  const jsonOk = monthOk && !(report && !report.gstin);
  const rateHead = [t('reports.rate'), t('reports.taxable'), t('reports.cgst'), t('reports.sgst')];
  const rateRows = (list) => (list ?? []).map((r) => ({ key: r.taxRate, cells: [`${r.taxRate}%`, n(r.taxableValue), n(r.cgst), n(r.sgst)] }));
  return (
    <>
      <section className="pos-card p-3" aria-label={t('reports.gstReport')}>
        <h2 className="h5">{t('reports.gstReport')}</h2>
        {state.status === 'loading' && <p className="pos-hint mb-0">{t('reports.gstLoading')}</p>}
        {state.status === 'error' && <p className="text-danger mb-0">{state.message || t('reports.gstFailed')}</p>}
        {report && (
          <>
            {report.gstin
              ? <p className="pos-hint">{t('reports.gstGstin', { gstin: report.gstin })}</p>
              : <p className="text-danger">{t('reports.gstNoGstin')}</p>}
            <div className="d-flex flex-wrap gap-4">
              <Figure label={t('reports.gstBills')} value={report.gstBillCount} />
              <Figure label={t('reports.gstTaxable')} value={n(report.taxableValue)} />
              <Figure label={t('reports.cgst')} value={n(report.cgst)} />
              <Figure label={t('reports.sgst')} value={n(report.sgst)} />
              <Figure label={t('reports.gstCreditTax')} value={n(Number(report.creditCgst) + Number(report.creditSgst))} />
              <Figure label={t('reports.gstNetTax')} value={n(Number(report.netCgst) + Number(report.netSgst))} />
              <Figure label={t('reports.gstOutside')} value={t('reports.gstCountAmount', { amount: n(report.outsideGstTotal), count: report.outsideGstBillCount })} />
              {Number(report.compositionBillCount) > 0 && (
                <Figure label={t('reports.gstComposition')} value={t('reports.gstCountAmount', { amount: n(report.compositionTotal), count: report.compositionBillCount })} />
              )}
            </div>
          </>
        )}
        <div className="d-flex flex-wrap align-items-end gap-2 mt-3">
          <div>
            <label htmlFor="gst-month" className="form-label">{t('reports.gstMonth')}</label>
            <input id="gst-month" type="month" className="form-control" value={month} onChange={(e) => setMonth(e.target.value)} />
          </div>
          <Download label={t('reports.gstr1Json')} href={jsonOk ? `/api/reports/gstr1.json?month=${month}` : null} />
          <Download label={t('reports.gstr1Csv')} href={monthOk ? `/api/reports/gstr1.csv?month=${month}` : null} />
        </div>
        {!monthOk && <p className="text-danger mb-0 mt-2" role="alert">{t('reports.gstMonthWrong')}</p>}
        <p className="pos-hint mb-0 mt-2">{t('reports.gstr1Hint')}</p>
      </section>
      {report && (
        <>
          <ReportTable title={t('reports.gstByRate')} head={rateHead} empty={t('reports.noGst')} rows={rateRows(report.byRate)} />
          <ReportTable title={t('reports.gstB2c')} head={rateHead} empty={t('reports.noGst')} rows={rateRows(report.b2cByRate)} />
          <ReportTable title={t('reports.gstB2b')}
            head={[t('reports.gstInvoice'), t('reports.date'), t('reports.gstCustomerGstin'), t('reports.gstCustomer'), t('reports.taxable'), t('reports.cgst'), t('reports.sgst'), t('reports.total')]}
            empty={t('reports.gstNoB2b')}
            rows={(report.b2b ?? []).map((b) => ({ key: b.invoiceNumber, cells: [b.invoiceNumber, b.date, b.buyerGstin, b.buyerName ?? '-', n(b.taxableValue), n(b.cgst), n(b.sgst), n(b.total)] }))} />
          <ReportTable title={t('reports.gstCredit')}
            head={[t('reports.gstCreditNote'), t('reports.date'), t('reports.gstInvoice'), t('reports.gstReason'), t('reports.taxable'), t('reports.cgst'), t('reports.sgst'), t('reports.total')]}
            empty={t('reports.gstNoCredit')}
            rows={(report.creditNotes ?? []).map((c) => ({ key: c.number, cells: [c.number, c.date, c.billNumber, c.reason, n(c.taxableValue), n(c.cgst), n(c.sgst), n(c.total)] }))} />
          <ReportTable title={t('reports.gstSeries')}
            head={[t('reports.gstKind'), t('reports.gstFirst'), t('reports.gstLast'), t('reports.gstIssued'), t('reports.gstCancelled')]}
            empty={t('reports.gstNoSeries')}
            rows={(report.documents ?? []).map((d) => ({ key: d.kind, cells: [d.kind === 'Invoices' ? t('reports.gstSeriesInvoices') : t('reports.gstSeriesCredit'), d.first ?? '-', d.last ?? '-', d.issued, d.cancelled] }))} />
        </>
      )}
    </>
  );
}
