// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { translate } from '../i18n/I18nContext';
import { billWhatsAppUrl } from '../components/billShare';
import BillReceipt from './BillReceipt';
import DayReport from './DayReport';

// GST1c: GST details on the printed bill (computer-generated note on a tax invoice or bill of supply), in the WhatsApp
// bill text (kind, outlet GSTIN and FSSAI, date, taxable value, CGST and SGST per rate, round-off, tax note) and on the
// Z report (GST given back on credit notes and the net GST of the day).

const NOTE = 'Computer-generated bill. No signature needed.';
const COMPOSITION_NOTE = 'Composition taxable person, not eligible to collect tax on supplies.';
const STORE = { restaurantName: 'Anand Thali House', outletName: 'Station Road', address: 'Station Road, Anand', phone: '9876543210', gstin: '24ABCDE1234F1Z5', fssai: '10720011000123', footer: 'Follow us @anandthali' };

const GST_BILL = {
  id: 7, invoiceNumber: 'INV/26-27/000007', taxMode: 'Regular', taxNote: null, issuedAt: '2026-11-15T06:30:00Z', status: 'Unpaid',
  orderLabel: 'Table 5', tokenNumber: 12, customerName: null,
  itemsTotal: 500, discount: 0, taxableValue: 500, cgst: 16.4, sgst: 16.4, roundOff: 0.2, total: 533, amountDue: 533, printCount: 0,
  store: STORE,
  lines: [
    { itemName: 'Paneer Tikka', quantity: 2, unitPrice: 220, amount: 440 },
    { itemName: 'Cola', quantity: 1, unitPrice: 60, amount: 60 },
  ],
  taxSummary: [{ taxRate: 5, taxableValue: 440, cgst: 11, sgst: 11 }, { taxRate: 18, taxableValue: 60, cgst: 5.4, sgst: 5.4 }],
  payments: [],
};

const SUPPLY_BILL = {
  ...GST_BILL, taxMode: 'Composition', taxNote: COMPOSITION_NOTE, cgst: 0, sgst: 0, roundOff: 0, total: 500, amountDue: 500, taxSummary: [],
};

const PLAIN_BILL = {
  ...GST_BILL, taxMode: 'None', cgst: 0, sgst: 0, roundOff: 0, total: 500, amountDue: 500, taxSummary: [],
  store: { restaurantName: 'Anand Thali House', outletName: 'Station Road' },
};

const REPORT = {
  businessDate: '2026-11-15', restaurantName: 'Anand Thali House', outletName: 'Station Road', gstin: '24ABCDE1234F1Z5', generatedAt: '2026-11-15T17:00:00Z',
  firstInvoice: 'INV/26-27/000001', lastInvoice: 'INV/26-27/000003', billCount: 3,
  itemsTotal: 1000, discount: 0, taxableValue: 1000, cgst: 25, sgst: 25, roundOff: 0, total: 1050,
  payments: [{ method: 'Cash', count: 3, amount: 1050 }], amountReceived: 1050, unpaidCount: 0, amountDue: 0,
  taxSummary: [{ taxRate: 5, taxableValue: 1000, cgst: 25, sgst: 25 }], items: [],
  voidCount: 0, voidTotal: 0, voidedBills: [], shifts: [],
  creditNotes: [{ id: 1, number: 'CN2627/0001', billNumber: 'INV/26-27/000001', reason: 'Refund' }],
  creditTaxable: 100, creditCgst: 2.5, creditSgst: 2.5, creditTotal: 105, netSales: 945,
};

const enT = (key, vars) => translate('en', key, vars);
const whatsAppLines = (bill) => decodeURIComponent(billWhatsAppUrl(bill, enT).split('?text=')[1]).split('\n');

afterEach(cleanup);

describe('GST1c GST on the printed bill', () => {
  it('GST1c a tax invoice prints the GST details and the computer-generated note', () => {
    render(<BillReceipt bill={GST_BILL} />);
    expect(screen.getByText('TAX INVOICE')).toBeInTheDocument();
    expect(screen.getByText('GSTIN: 24ABCDE1234F1Z5')).toBeInTheDocument();
    expect(screen.getByText('FSSAI: 10720011000123')).toBeInTheDocument();
    expect(screen.getByText('Taxable value')).toBeInTheDocument();
    expect(screen.getByText('CGST 2.5%')).toBeInTheDocument();
    expect(screen.getByText('Round off')).toBeInTheDocument();
    expect(screen.getByTestId('bill-signature-note')).toHaveTextContent(NOTE);
  });

  it('GST1c a bill of supply has the note and the composition line but no CGST or SGST', () => {
    render(<BillReceipt bill={SUPPLY_BILL} />);
    expect(screen.getByText('BILL OF SUPPLY')).toBeInTheDocument();
    expect(screen.getByText(COMPOSITION_NOTE)).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(screen.queryByText(/CGST/)).not.toBeInTheDocument();
    expect(screen.queryByText('Taxable value')).not.toBeInTheDocument();
  });

  it('GST1c a No GST bill has no signature note (negative)', () => {
    render(<BillReceipt bill={PLAIN_BILL} />);
    expect(screen.getByText('BILL')).toBeInTheDocument();
    expect(screen.queryByTestId('bill-signature-note')).not.toBeInTheDocument();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it('GST1c prints the note in the print language (Gujarati and Hindi)', () => {
    const { unmount } = render(<BillReceipt bill={GST_BILL} lang="gu" />);
    expect(screen.getByTestId('bill-signature-note')).toHaveTextContent('કમ્પ્યુટરથી બનેલું બિલ. સહીની જરૂર નથી.');
    unmount();
    render(<BillReceipt bill={GST_BILL} lang="hi" />);
    expect(screen.getByTestId('bill-signature-note')).toHaveTextContent('कंप्यूटर से बना बिल। हस्ताक्षर की ज़रूरत नहीं।');
  });
});

describe('GST1c GST on the WhatsApp bill', () => {
  it('GST1c a tax invoice lists kind, GSTIN, FSSAI, date, items, taxable value, CGST and SGST per rate and round-off', () => {
    expect(whatsAppLines(GST_BILL)).toEqual([
      'Anand Thali House · Bill INV/26-27/000007',
      'Tax invoice',
      'GSTIN 24ABCDE1234F1Z5',
      'FSSAI 10720011000123',
      'Date: 15/11/2026, 12:00 pm',
      '2 x Paneer Tikka = ₹440.00',
      '1 x Cola = ₹60.00',
      'Taxable value: ₹500.00',
      'CGST 2.5%: ₹11.00',
      'SGST 2.5%: ₹11.00',
      'CGST 9%: ₹5.40',
      'SGST 9%: ₹5.40',
      'Round off: ₹0.20',
      'Total: ₹533.00',
      'Due: ₹533.00',
      'Follow us @anandthali',
    ]);
  });

  it('GST1c a bill of supply names its kind and the composition line without CGST or SGST', () => {
    const text = whatsAppLines(SUPPLY_BILL);
    expect(text).toContain('Bill of supply');
    expect(text).toContain(COMPOSITION_NOTE);
    expect(text.join('\n')).not.toContain('CGST');
    expect(text.join('\n')).not.toContain('Taxable value');
  });

  it('GST1c a No GST bill without an outlet GSTIN has no GST lines (negative)', () => {
    const text = whatsAppLines(PLAIN_BILL).join('\n');
    expect(text).not.toContain('Tax invoice');
    expect(text).not.toContain('GSTIN');
    expect(text).not.toContain('FSSAI');
    expect(text).not.toContain('Taxable value');
    expect(text).not.toContain('Round off');
    expect(text).toContain('Date: 15/11/2026, 12:00 pm');
  });
});

describe('GST1c GST on the Z report', () => {
  it('GST1c shows CGST and SGST given back on credit notes and the net GST of the day', () => {
    render(<DayReport report={REPORT} />);
    expect(screen.getByText('CGST on credit notes').nextSibling).toHaveTextContent('-2.50');
    expect(screen.getByText('SGST on credit notes').nextSibling).toHaveTextContent('-2.50');
    expect(screen.getByText('Net GST').nextSibling).toHaveTextContent('45.00');
  });

  it('GST1c has no credit note GST lines when the credit notes carried no GST (negative)', () => {
    render(<DayReport report={{ ...REPORT, creditCgst: 0, creditSgst: 0 }} />);
    expect(screen.queryByText('CGST on credit notes')).not.toBeInTheDocument();
    expect(screen.queryByText('SGST on credit notes')).not.toBeInTheDocument();
    expect(screen.queryByText('Net GST')).not.toBeInTheDocument();
    expect(screen.getByText('NET SALES')).toBeInTheDocument();
  });
});
