import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// COMP3 (Mahesh, 19 Dec 2026): the server already sends the day's complimentary value (DayReportDto.ComplimentaryValue),
// but the Z report never showed it. It now prints "Given free (complimentary, not in sales)" when there was any.
const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
const report = read('./DayReport.jsx');

describe('COMP3 complimentary on the Z report', () => {
  it('shows the complimentary value when there was any', () => {
    expect(report).toContain("Number(r.complimentaryValue ?? 0) > 0");
    expect(report).toContain("t('print.dayComplimentary')");
  });

  it('has the text in English, Gujarati and Hindi', () => {
    for (const lang of ['en', 'gu', 'hi']) {
      const words = JSON.parse(read(`../i18n/${lang}.json`));
      expect(words['print.dayComplimentary'], lang).toBeTruthy();
    }
    expect(JSON.parse(read('../i18n/en.json'))['print.dayComplimentary']).toMatch(/not in sales/);
  });

  it('negative: it is not added to net sales', () => {
    const net = report.indexOf("t('print.netSales')");
    expect(net).toBeGreaterThan(-1);
    expect(report.slice(Math.max(0, net - 400), net)).not.toContain('complimentaryValue');
  });
});
