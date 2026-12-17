import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import ReportTable from './ReportTable';

// GUEST1b (billing gaps, spec 26): guests and spend per guest for the days the Reports page shows (GET /api/reports/guests).
// Owner and manager only, like the rest of the Reports page. Bills without a number of guests stay out of the average.
function Figure({ label, value }) {
  return <div><div className="pos-hint">{label}</div><div className="h4 mb-0">{value}</div></div>;
}

export default function GuestReportSection({ from, to }) {
  const t = useT();
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    let live = true;
    async function load() {
      setState({ status: 'loading' });
      try {
        const res = await fetch(`/api/reports/guests?from=${from}&to=${to}`);
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (res.ok && Array.isArray(data.days)) setState({ status: 'ready', report: data });
        else setState({ status: 'error', message: data.message });
      } catch {
        if (live) setState({ status: 'error' });
      }
    }
    void load();
    return () => { live = false; };
  }, [from, to]);

  const report = state.status === 'ready' ? state.report : null;
  return (
    <section className="pos-card p-3" aria-label={t('guestReport.title')}>
      <h2 className="h5">{t('guestReport.title')}</h2>
      {state.status === 'loading' && <p className="pos-hint mb-0">{t('guestReport.loading')}</p>}
      {state.status === 'error' && <p className="text-danger mb-0">{state.message || t('guestReport.failed')}</p>}
      {report && Number(report.guests) === 0 && <p className="pos-hint mb-0" data-testid="guest-report-none">{t('guestReport.none')}</p>}
      {report && Number(report.guests) > 0 && (
        <>
          <div className="d-flex flex-wrap gap-4 mb-3">
            <Figure label={t('guestReport.guests')} value={report.guests} />
            <Figure label={t('guestReport.dineInBills')} value={report.dineInBills} />
            <Figure label={t('guestReport.average')} value={formatMoney(report.averagePerGuest)} />
          </div>
          <ReportTable
            title={t('guestReport.byDay')}
            head={[t('reports.date'), t('guestReport.guests'), t('guestReport.bills'), t('guestReport.average')]}
            rows={report.days.map((d) => ({ key: d.date, cells: [d.date, d.guests, d.bills, formatMoney(d.averagePerGuest)] }))}
          />
          {Number(report.billsWithGuests) < Number(report.dineInBills) && (
            <p className="pos-hint mt-2 mb-0">{t('guestReport.someMissing', { count: Number(report.dineInBills) - Number(report.billsWithGuests) })}</p>
          )}
        </>
      )}
    </section>
  );
}
