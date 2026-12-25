import React from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney, parseServerDate } from '../ui/format';
import { differenceKey } from './retailShifts';

const when = (value) => parseServerDate(value)?.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) ?? '';

// P6-01b (Mahesh, 15 Dec 2026): the X report (shift still open) or Z report (shift closed), printable on the bill printer.
export default function RetailShiftReport({ report, shopName }) {
  const t = useT();
  if (!report) return null;
  const rows = [
    ['openingCash', report.openingCash],
    ['cashSales', report.cashSales],
    ['khataCashIn', report.khataCashIn],
    ['cashRefunds', -Number(report.cashRefunds)],
  ];
  // GCASH1: every time cash was put in or taken out, with its reason.
  const moves = report.moves ?? [];
  const kind = report.kind === 'Z' ? 'retail.shifts.zReport' : 'retail.shifts.xReport';
  return (
    <div className="retail-receipt retail-shift-report" data-testid="retail-shift-report">
      <div className="retail-receipt-head">
        {shopName && <div className="retail-receipt-shop">{shopName}</div>}
        <div className="retail-receipt-title">{t(kind)}</div>
        <div>{t('retail.shifts.cashierIs', { name: report.userName })}</div>
        <div>{t('retail.shifts.openedAt', { time: when(report.openedAt) })}</div>
        {report.closedAt && <div>{t('retail.shifts.closedAtBy', { time: when(report.closedAt), name: report.closedBy ?? '' })}</div>}
      </div>
      <table className="retail-receipt-table">
        <tbody>
          <tr><td>{t('retail.shifts.bills')}</td><td className="num" data-testid="retail-shift-bills">{report.bills}</td></tr>
          <tr><td>{t('retail.shifts.sales')}</td><td className="num">{formatMoney(report.sales)}</td></tr>
          <tr><td>{t('retail.shifts.upiSales')}</td><td className="num">{formatMoney(report.upiSales)}</td></tr>
          <tr><td>{t('retail.shifts.khataSales')}</td><td className="num">{formatMoney(report.khataSales)}</td></tr>
          <tr><td>{t('retail.shifts.discounts')}</td><td className="num">{formatMoney(report.discounts)}</td></tr>
          <tr><td>{t('retail.shifts.returns', { count: report.returns })}</td><td className="num">{formatMoney(Number(report.cashRefunds) + Number(report.upiRefunds))}</td></tr>
          <tr><td>{t('retail.shifts.khataUpiIn')}</td><td className="num">{formatMoney(report.khataUpiIn)}</td></tr>
        </tbody>
      </table>
      <table className="retail-receipt-table">
        <tbody>
          {rows.map(([key, value]) => (
            <tr key={key}><td>{t(`retail.shifts.${key}`)}</td><td className="num">{formatMoney(value)}</td></tr>
          ))}
          {moves.map((m) => (
            <tr key={m.id} data-testid="retail-shift-move"><td>{t(`retail.cash.${m.kind}`)}: {m.reason}</td><td className="num">{formatMoney(m.kind === 'in' ? m.amount : -Number(m.amount))}</td></tr>
          ))}
          <tr><th>{t('retail.shifts.expected')}</th><th className="num" data-testid="retail-shift-expected">{formatMoney(report.expectedCash)}</th></tr>
          {report.countedCash != null && (
            <>
              {report.counts?.map((c) => (
                <tr key={c.value}><td>{`₹${c.value} × ${c.count}`}</td><td className="num">{formatMoney(c.amount)}</td></tr>
              ))}
              <tr><th>{t('retail.shifts.counted')}</th><th className="num" data-testid="retail-shift-counted">{formatMoney(report.countedCash)}</th></tr>
              <tr>
                <th>{t(differenceKey(Number(report.difference)))}</th>
                <th className="num" data-testid="retail-shift-difference">{formatMoney(Math.abs(Number(report.difference)))}</th>
              </tr>
            </>
          )}
        </tbody>
      </table>
      {report.note && <div>{t('retail.shifts.noteIs', { note: report.note })}</div>}
    </div>
  );
}
