import React from 'react';
import { useCapabilities } from '../CapabilityContext';
import { printT, money, billDateTime, halfRate, lineParts, totalQty, paidLabel } from './printText';
import './print.css';
import { discountLabel } from '../components/categoryDiscount';

// The printed bill. Everything comes from the saved bill, so a reprint always matches the original.
export default function BillReceipt({
  bill,
  lang = 'en',
  width = 80,
  duplicate = false,
  qrUrl = null,
  reviewQrUrl = null,
  feedbackQrUrl = null,
  bigToken = undefined,
  logoUrl = null,
  billQrUrl = null,
}) {
  const t = printT(lang);
  const { has } = useCapabilities();
  const showBigToken = (bigToken ?? has('tokens')) && Number(bill.tokenNumber) > 0;
  const store = bill.store ?? {};
  const regular = bill.taxMode === 'Regular';
  const payments = bill.payments ?? [];
  // BILL1a2: each bill line with its dish name and options split (options print under the dish).
  // CHG1c (Mahesh, 18 Dec 2026): packing and delivery charges print under the Sub total, not among the dishes.
  const rows = (bill.lines ?? []).filter((line) => !line.chargeKind).map((line, n) => ({ ...lineParts(line), line, key: `line-${n}` }));
  const chargeRows = (bill.lines ?? []).filter((line) => line.chargeKind);

  return (
    <div className={`receipt receipt-${width}`} data-testid="bill-receipt">
      <div className="receipt-center">
        {/* BILL1b2: the outlet logo at the top (black and white, at most 48 mm = 384 printer dots wide) when the owner turned it on. */}
        {logoUrl && <img className="receipt-logo" src={logoUrl} alt={t('print.logo')} data-testid="bill-logo" />}
        <div className="receipt-big">{store.restaurantName}</div>
        {store.outletName && store.outletName !== store.restaurantName && <div>{store.outletName}</div>}
        {store.address && <div>{store.address}</div>}
        {/* BILL1b2: the owner's bill header (2 lines of 48, saved on the bill) under the address. */}
        {store.header && <div className="receipt-header-text" data-testid="bill-header">{store.header}</div>}
        {store.phone && <div>{t('print.phone')}: {store.phone}</div>}
        {store.gstin && <div>{t('print.gstin')}: {store.gstin}</div>}
        {store.fssai && <div>{t('print.fssai')}: {store.fssai}</div>}
        <div className="receipt-title">{t(`print.title.${bill.taxMode}`)}</div>
        {showBigToken && (
          <div className="receipt-token-block" data-testid="bill-big-token">
            <div className="receipt-token-label">{t('print.tokenBig')}</div>
            <div className="receipt-token-big">{bill.tokenNumber}</div>
          </div>
        )}
        {duplicate && <div className="receipt-flag">{t('print.duplicate')}</div>}
        {bill.status === 'Void' && <div className="receipt-flag">{t('print.void')}</div>}
      </div>

      <div className="receipt-line" />
      <div className="receipt-row"><span>{t('print.billNo')}</span><span>{bill.invoiceNumber}</span></div>
      <div className="receipt-row"><span>{t('print.date')}</span><span>{billDateTime(bill.issuedAt)}</span></div>
      <div className="receipt-row"><span>{bill.orderLabel}</span><span>{t('print.token')} {bill.tokenNumber}</span></div>
      {/* BILL1a2: who made the bill and, for dine-in, who took the order (saved on the bill, so a reprint matches). */}
      {bill.cashierName && <div className="receipt-row"><span>{t('print.cashier')}</span><span>{bill.cashierName}</span></div>}
      {bill.waiterName && <div className="receipt-row"><span>{t('print.waiter')}</span><span>{bill.waiterName}</span></div>}
      {Number(bill.guests) > 0 && <div className="receipt-row" data-testid="receipt-guests"><span>{t('print.guests')}</span><span>{bill.guests}</span></div>}
      {/* GST1a2: a bill with the customer's GSTIN or address names who it is billed to (SAC 996331 with a GSTIN). */}
      {(bill.buyerGstin || bill.buyerAddress) && (
        <div className="receipt-buyer">
          <div>{t('print.billedTo')}: {bill.customerName}</div>
          {bill.buyerAddress && <div>{bill.buyerAddress}</div>}
          {bill.buyerGstin && <div>{t('print.buyerGstin')}: {bill.buyerGstin}</div>}
          {bill.sac && <div>{t('print.sac')}: {bill.sac}</div>}
        </div>
      )}
      {!bill.buyerGstin && !bill.buyerAddress && bill.customerName && (
        <div className="receipt-row"><span>{t('print.customer')}</span><span>{bill.customerName}</span></div>
      )}
      {/* DLV1b: a delivery bill says where it goes and the mobile to call. */}
      {bill.deliveryAddress && (
        <div className="receipt-buyer" data-testid="deliver-to">
          <div>{t('print.deliverTo')}{bill.customerPhone ? `: ${bill.customerPhone}` : ''}</div>
          <div>{bill.deliveryAddress}</div>
        </div>
      )}

      <div className="receipt-line" />
      <table>
        <thead>
          <tr><th>{t('print.item')}</th><th className="num">{t('print.qty')}</th><th className="num">{t('print.rate')}</th><th className="num">{t('print.amount')}</th></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <React.Fragment key={row.key}>
              <tr>
                <td className="receipt-item-name">{row.line.chargeKind ? t(`print.charge${row.line.chargeKind}`) : row.name}{row.line.complimentary ? ` ${t('print.free')}` : ''}</td>
                <td className="num">{row.line.quantity}</td>
                <td className="num">{money(row.line.unitPrice)}</td>
                <td className="num">{money(row.line.amount)}</td>
              </tr>
              {row.options.map((option) => (
                <tr key={`${row.key}-${option}`} className="receipt-option"><td colSpan={4}>{option}</td></tr>
              ))}
            </React.Fragment>
          ))}
        </tbody>
      </table>

      <div className="receipt-line" />
      <div className="receipt-note" data-testid="bill-total-qty">{t('print.totalQty', { count: totalQty(bill.lines) })}</div>
      {/* COMP1b / COMP2: the menu value given free is a note, not a line among the amounts, so it does not look added */}
      {Number(bill.complimentaryValue) > 0 && (
        <div className="receipt-note" data-testid="bill-comp-row">{t('print.complimentary', { reason: bill.complimentaryReason ?? '' })}: {money(bill.complimentaryValue)}</div>
      )}
      <div className="receipt-row"><span>{t('print.subtotal')}</span><span>{money(bill.itemsTotal)}</span></div>
      {/* BOGO1b: the free pieces come off before the bill discount */}
      {Number(bill.buyOneGetOneValue) > 0 && (
        <div className="receipt-row" data-testid="bill-bogo-row"><span>{t('print.bogo')}</span><span>-{money(bill.buyOneGetOneValue)}</span></div>
      )}
      {Number(bill.discount) > 0 && <div className="receipt-row" data-testid="receipt-discount"><span>{discountLabel(bill, t, 'print.discount')}</span><span>-{money(bill.discount)}</span></div>}
      {/* COMP2: the complimentary value is now a note above the Sub total */}
      {chargeRows.map((line) => (
        <div className="receipt-row" data-testid="bill-charge-row" key={`charge-${line.chargeKind}`}>
          <span>{t(`print.charge${line.chargeKind}`)}</span><span>{money(line.amount)}</span>
        </div>
      ))}
      {regular && <div className="receipt-row"><span>{t('print.taxable')}</span><span>{money(bill.taxableValue)}</span></div>}
      {regular && (bill.taxSummary ?? []).filter((row) => Number(row.taxRate) > 0).map((row) => (
        <React.Fragment key={row.taxRate}>
          <div className="receipt-row"><span>{t('print.cgst', { rate: halfRate(row.taxRate) })}</span><span>{money(row.cgst)}</span></div>
          <div className="receipt-row"><span>{t('print.sgst', { rate: halfRate(row.taxRate) })}</span><span>{money(row.sgst)}</span></div>
        </React.Fragment>
      ))}
      {Number(bill.roundOff) !== 0 && <div className="receipt-row"><span>{t('print.roundOff')}</span><span>{money(bill.roundOff)}</span></div>}
      <div className="receipt-row receipt-total"><span>{t('print.total')}</span><span>₹{money(bill.total)}</span></div>
      {Number(bill.discount) > 0 && (
        <div className="receipt-center receipt-note" data-testid="bill-you-saved">{t('print.youSaved', { amount: money(bill.discount) })}</div>
      )}
      {/* BILL1a3: points this bill earned and the loyalty guest's balance after it (saved on the bill, so a reprint matches). */}
      {bill.pointsBalance != null && (
        <div className="receipt-center receipt-note" data-testid="bill-points">
          {t('print.points', { earned: bill.pointsEarned ?? 0, balance: bill.pointsBalance })}
        </div>
      )}

      {payments.length > 0 && <div className="receipt-line" />}
      {payments.map((p) => (
        <React.Fragment key={p.id}>
          <div className="receipt-row"><span>{paidLabel(t, p.method)}</span><span>₹{money(p.amount)}</span></div>
          {p.tendered != null && <div className="receipt-row receipt-note"><span>{t('print.tendered')}</span><span>{money(p.tendered)}</span></div>}
          {p.change != null && Number(p.change) > 0 && <div className="receipt-row receipt-note"><span>{t('print.change')}</span><span>{money(p.change)}</span></div>}
        </React.Fragment>
      ))}
      {bill.status === 'Paid' && <div className="receipt-center receipt-title">{t('print.paid')}</div>}
      {bill.status === 'Unpaid' && Number(bill.amountDue) > 0 && (
        <>
          <div className="receipt-row"><span>{t('print.due')}</span><span>{money(bill.amountDue)}</span></div>
          {qrUrl && (
            <div className="receipt-center">
              <img className="receipt-qr" src={qrUrl} alt={t('print.scanToPay')} />
              <div className="receipt-note">{t('print.scanToPay')}</div>
            </div>
          )}
        </>
      )}

      {bill.taxNote && <div className="receipt-center receipt-note" style={{ marginTop: '2mm' }}>{bill.taxNote}</div>}
      {/* GST1c: a tax invoice or bill of supply made by the POS carries the computer-generated note instead of a signature. */}
      {(regular || bill.taxMode === 'Composition') && (
        <div className="receipt-center receipt-note" data-testid="bill-signature-note">{t('print.signatureNote')}</div>
      )}
      <div className="receipt-line" />
      {store.footer && <div className="receipt-center">{store.footer}</div>}
      {feedbackQrUrl && (
        <div className="receipt-center">
          <img className="receipt-qr" src={feedbackQrUrl} alt={t('print.feedback')} />
          <div className="receipt-note">{t('print.feedback')}</div>
        </div>
      )}
      {reviewQrUrl && (
        <div className="receipt-center">
          <img className="receipt-qr" src={reviewQrUrl} alt={t('print.reviewUs')} />
          <div className="receipt-note">{t('print.reviewUs')}</div>
        </div>
      )}
      {/* BILL1b2: QR of the WhatsApp bill link, so the customer gets this bill on the phone. */}
      {billQrUrl && (
        <div className="receipt-center" data-testid="bill-link-qr">
          <img className="receipt-qr" src={billQrUrl} alt={t('print.billQr')} />
          <div className="receipt-note">{t('print.billQr')}</div>
        </div>
      )}
      <div className="receipt-center">{t('print.thanks')}</div>
    </div>
  );
}
