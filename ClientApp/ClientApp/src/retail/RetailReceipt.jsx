import React from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import './retail.css';

const qtyText = (line) => (line.unit === 'kg' || line.unit === 'litre' ? Number(line.quantity).toFixed(3) : String(Number(line.quantity)));

// RTL04 (Mahesh, 15 Dec 2026): the printed grocery bill (tax invoice). Everything comes from the saved bill, so a reprint
// matches the original: MRP and rate per line, "you saved", HSN-wise CGST and SGST, cash and UPI.
export default function RetailReceipt({ bill, store }) {
  const t = useT();
  const shop = store ?? {};
  const paidAt = bill.paidAt ? new Date(bill.paidAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  return (
    <div className="retail-receipt" data-testid="retail-receipt">
      <div className="retail-receipt-head">
        {shop.shopName && <div className="retail-receipt-shop">{shop.shopName}</div>}
        {shop.outletName && shop.outletName !== shop.shopName && <div>{shop.outletName}</div>}
        {shop.address && <div>{shop.address}</div>}
        {shop.header && <div>{shop.header}</div>}
        {shop.phone && <div>{t('retail.receipt.phone', { phone: shop.phone })}</div>}
        {shop.gstin && <div>{t('retail.receipt.gstin', { gstin: shop.gstin })}</div>}
        <div className="retail-receipt-title">{t('retail.receipt.title')}</div>
        <div>{t('retail.receipt.number', { number: bill.billNo ?? bill.number })}{paidAt && ` · ${paidAt}`}</div>
      </div>

      <table className="retail-receipt-table retail-receipt-items">
        <thead>
          <tr>
            <th>{t('retail.receipt.item')}</th>
            <th className="num">{t('retail.receipt.qty')}</th>
            <th className="num">{t('retail.receipt.mrp')}</th>
            <th className="num">{t('retail.receipt.rate')}</th>
            <th className="num">{t('retail.receipt.amount')}</th>
          </tr>
        </thead>
        <tbody>
          {bill.lines.map((line, n) => (
            <tr key={`${line.productId}-${n}`}>
              <td>
                {line.name}
                {line.localName && <div className="retail-receipt-local">{line.localName}</div>}
                {Number(line.offerSaving) > 0 && (
                  <div className="retail-receipt-offer">{t('retail.receipt.offer', { name: line.offerName ?? '', amount: Number(line.offerSaving).toFixed(2) })}</div>
                )}
              </td>
              <td className="num">{qtyText(line)}</td>
              <td className="num">{Number(line.mrp).toFixed(2)}</td>
              <td className="num">{Number(line.price).toFixed(2)}</td>
              <td className="num">{Number(line.total).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="retail-receipt-totals">
        <div><dt>{t('retail.receipt.items', { count: bill.lines.length })}</dt><dd>{formatMoney(bill.gross)}</dd></div>
        {Number(bill.discount) > 0 && (
          <div><dt>{t('retail.receipt.discount', { name: bill.discountName ?? '' })}</dt><dd>-{formatMoney(bill.discount)}</dd></div>
        )}
        {Number(bill.roundOff) !== 0 && <div><dt>{t('retail.receipt.roundOff')}</dt><dd>{formatMoney(bill.roundOff)}</dd></div>}
        <div className="retail-receipt-net"><dt>{t('retail.receipt.net')}</dt><dd>{formatMoney(bill.total)}</dd></div>
        {Number(bill.cash) > 0 && <div><dt>{t('retail.receipt.cash')}</dt><dd>{formatMoney(bill.cash)}</dd></div>}
        {Number(bill.upi) > 0 && <div><dt>{t('retail.receipt.upi')}</dt><dd>{formatMoney(bill.upi)}</dd></div>}
        {Number(bill.khata) > 0 && <div><dt>{t('retail.receipt.khata')}</dt><dd>{formatMoney(bill.khata)}</dd></div>}
        {Number(bill.change) > 0 && <div><dt>{t('retail.receipt.change')}</dt><dd>{formatMoney(bill.change)}</dd></div>}
      </dl>

      {Number(bill.saving) > 0 && (
        <div className="retail-receipt-saved" data-testid="retail-saved">
          {t('retail.receipt.saved', { amount: formatMoney(bill.saving), mrp: formatMoney(bill.mrpTotal) })}
        </div>
      )}

      {bill.hsn.length > 0 && (
        <table className="retail-receipt-table retail-receipt-hsn" aria-label={t('retail.receipt.hsnTitle')}>
          <thead>
            <tr>
              <th>{t('retail.receipt.hsn')}</th>
              <th className="num">{t('retail.receipt.gst')}</th>
              <th className="num">{t('retail.receipt.taxable')}</th>
              <th className="num">{t('retail.receipt.cgst')}</th>
              <th className="num">{t('retail.receipt.sgst')}</th>
            </tr>
          </thead>
          <tbody>
            {bill.hsn.map((row) => (
              <tr key={`${row.hsn}-${row.gstRate}`}>
                <td>{row.hsn || '-'}</td>
                <td className="num">{`${Number(row.gstRate)}%`}</td>
                <td className="num">{Number(row.taxable).toFixed(2)}</td>
                <td className="num">{Number(row.cgst).toFixed(2)}</td>
                <td className="num">{Number(row.sgst).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {shop.footer && <div className="retail-receipt-foot">{shop.footer}</div>}
    </div>
  );
}
