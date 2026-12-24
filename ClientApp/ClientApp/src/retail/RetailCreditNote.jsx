import React from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney, parseServerDate } from '../ui/format';
import { noteQty, refundKey, taxRows } from './retailCreditNotes';
import './retail.css';

const day = (value) => parseServerDate(value)?.toLocaleDateString('en-IN', { dateStyle: 'medium' }) ?? '';

// P7-05b (Mahesh, 15 Dec 2026): the printed grocery credit note. It prints with the shop's own header, the bill it is
// against, what came back, the GST taken back by rate, and how the money went back. Everything comes from the server.
export default function RetailCreditNote({ note, store }) {
  const t = useT();
  const shop = store ?? {};
  const taxes = taxRows(note);
  return (
    <div className="retail-receipt" data-testid="retail-credit-note">
      <div className="retail-receipt-head">
        {shop.shopName && <div className="retail-receipt-shop">{shop.shopName}</div>}
        {shop.outletName && shop.outletName !== shop.shopName && <div>{shop.outletName}</div>}
        {shop.address && <div>{shop.address}</div>}
        {shop.phone && <div>{t('retail.receipt.phone', { phone: shop.phone })}</div>}
        {shop.gstin && <div>{t('retail.receipt.gstin', { gstin: shop.gstin })}</div>}
        <div className="retail-receipt-title">{t('retail.cn.title')}</div>
        <div data-testid="retail-credit-note-number">{t('retail.cn.number', { number: note.creditNoteNo ?? '-', date: day(note.createdAt) })}</div>
        <div>{t('retail.cn.against', { bill: note.billNo ?? note.saleNumber, date: day(note.billDate) })}</div>
        {note.customer && <div>{t('retail.cn.customer', { name: note.customer })}</div>}
      </div>

      <table className="retail-receipt-table">
        <thead>
          <tr>
            <th>{t('retail.receipt.item')}</th>
            <th className="num">{t('retail.receipt.qty')}</th>
            <th className="num">{t('retail.receipt.gst')}</th>
            <th className="num">{t('retail.receipt.amount')}</th>
          </tr>
        </thead>
        <tbody>
          {note.lines.map((line) => (
            <tr key={line.position}>
              <td>{line.name}</td>
              <td className="num">{noteQty(line)}</td>
              <td className="num">{`${Number(line.gstRate)}%`}</td>
              <td className="num">{Number(line.amount).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="retail-receipt-totals">
        <div className="retail-receipt-net"><dt>{t('retail.cn.total')}</dt><dd data-testid="retail-credit-note-total">{formatMoney(note.total)}</dd></div>
        <div><dt>{t('retail.cn.paidBack')}</dt><dd>{t(refundKey(note.refund))}</dd></div>
      </dl>

      {taxes.length > 0 && (
        <table className="retail-receipt-table retail-receipt-hsn" aria-label={t('retail.cn.taxTitle')}>
          <thead>
            <tr>
              <th>{t('retail.receipt.gst')}</th>
              <th className="num">{t('retail.receipt.taxable')}</th>
              <th className="num">{t('retail.receipt.cgst')}</th>
              <th className="num">{t('retail.receipt.sgst')}</th>
            </tr>
          </thead>
          <tbody>
            {taxes.map((row) => (
              <tr key={row.gstRate}>
                <td>{`${Number(row.gstRate)}%`}</td>
                <td className="num">{Number(row.taxable).toFixed(2)}</td>
                <td className="num">{Number(row.cgst).toFixed(2)}</td>
                <td className="num">{Number(row.sgst).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="retail-receipt-foot">{t('retail.cn.reason', { reason: note.reason })}</div>
      {shop.footer && <div className="retail-receipt-foot">{shop.footer}</div>}
    </div>
  );
}
