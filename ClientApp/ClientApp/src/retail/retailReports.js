// RTL09b (Mahesh, 15 Dec 2026): date helpers and rows for the grocery reports screen.

// yyyy-MM-dd of a local date.
export const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const dayOf = (text) => {
  const [y, m, d] = String(text).split('-').map(Number);
  return new Date(y, m - 1, d);
};

// Quick ranges, counted back from the shop's business day (base, yyyy-MM-dd) when the server has given it.
export function quickRange(kind, base) {
  const today = base ? dayOf(base) : new Date();
  if (kind === 'week') {
    const start = new Date(today);
    start.setDate(today.getDate() - 6);
    return { from: isoDay(start), to: isoDay(today) };
  }
  if (kind === 'month') return { from: isoDay(new Date(today.getFullYear(), today.getMonth(), 1)), to: isoDay(today) };
  return { from: isoDay(today), to: isoDay(today) };
}

// A problem with the typed dates as the key of its message, or null. The server checks again.
export function rangeProblem(range, maxDays = 92) {
  const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''));
  if (!ok(range.from) || !ok(range.to)) return 'retail.reports.badDate';
  const days = Math.round((dayOf(range.to) - dayOf(range.from)) / 86400000) + 1;
  if (days < 1) return 'retail.reports.endBeforeStart';
  if (days > maxDays) return 'retail.reports.tooLong';
  return null;
}

export const salesUrl = (range) => (range ? `/api/retail/reports/sales?from=${range.from}&to=${range.to}` : '/api/retail/reports/sales');
export const gstCsvUrl = (range) => `/api/retail/reports/gst.csv?from=${range.from}&to=${range.to}`;

// The money rows of a report as [key of the label, amount, test id], left out when a row is 0 and is not a main row.
export function moneyRows(report) {
  const rows = [
    ['retail.reports.cashIn', report.cashIn, 'retail-report-cash-in', true],
    ['retail.reports.upiIn', report.upiIn, 'retail-report-upi-in', true],
    ['retail.reports.khataGiven', report.khata, 'retail-report-khata', false],
    ['retail.reports.khataPaidCash', report.khataPaidCash, 'retail-report-khata-cash', false],
    ['retail.reports.khataPaidUpi', report.khataPaidUpi, 'retail-report-khata-upi', false],
    ['retail.reports.refundCash', report.returnCash, 'retail-report-refund-cash', false],
    ['retail.reports.refundUpi', report.returnUpi, 'retail-report-refund-upi', false],
    ['retail.reports.refundKhata', report.returnKhata, 'retail-report-refund-khata', false],
  ];
  return rows.filter(([, amount, , main]) => main || Number(amount) !== 0).map(([key, amount, id]) => [key, amount, id]);
}
