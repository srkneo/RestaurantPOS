import { describe, expect, it } from 'vitest';
import { gstCsvUrl, isoDay, moneyRows, quickRange, rangeProblem, salesUrl } from './retailReports';

describe('grocery report helpers', () => {
  it('counts quick ranges back from the business day', () => {
    expect(quickRange('today', '2026-12-15')).toEqual({ from: '2026-12-15', to: '2026-12-15' });
    expect(quickRange('week', '2026-12-03')).toEqual({ from: '2026-11-27', to: '2026-12-03' });
    expect(quickRange('month', '2026-12-15')).toEqual({ from: '2026-12-01', to: '2026-12-15' });
    expect(isoDay(new Date(2027, 0, 5))).toBe('2027-01-05');
  });

  it('checks the typed dates before asking the server', () => {
    expect(rangeProblem({ from: '2026-12-01', to: '2026-12-15' })).toBeNull();
    expect(rangeProblem({ from: '', to: '2026-12-15' })).toBe('retail.reports.badDate');
    expect(rangeProblem({ from: '2026-12-15', to: '2026-12-14' })).toBe('retail.reports.endBeforeStart');
    expect(rangeProblem({ from: '2026-01-01', to: '2026-04-30' })).toBe('retail.reports.tooLong');
    expect(rangeProblem({ from: '2026-01-01', to: '2026-04-02' })).toBeNull();
  });

  it('builds the addresses and keeps only money rows that matter', () => {
    expect(salesUrl(null)).toBe('/api/retail/reports/sales');
    expect(salesUrl({ from: '2026-12-01', to: '2026-12-02' })).toBe('/api/retail/reports/sales?from=2026-12-01&to=2026-12-02');
    expect(gstCsvUrl({ from: '2026-12-01', to: '2026-12-02' })).toBe('/api/retail/reports/gst.csv?from=2026-12-01&to=2026-12-02');
    const rows = moneyRows({ cashIn: 0, upiIn: 236, khata: 158, khataPaidCash: 0, khataPaidUpi: 0, returnCash: 40, returnUpi: 0, returnKhata: 0 });
    expect(rows.map(([key]) => key)).toEqual(['retail.reports.cashIn', 'retail.reports.upiIn', 'retail.reports.khataGiven', 'retail.reports.refundCash']);
  });
});
