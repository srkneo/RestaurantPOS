// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import BillReceipt from './BillReceipt';
import { PrintBillPage } from './PrintPages';
import PublicBillPage from './PublicBillPage';

// BILL1b2: the printed bill shows the outlet logo at the top, the owner's bill header under the address and a QR of the
// WhatsApp bill link (Scan to get this bill on your phone), each only when the owner turned it on.

const STORE = {
  restaurantName: 'Anand Thali House', address: 'Station Road, Anand', footer: 'Visit again',
  header: 'Open 8 am to 11 pm\nInstagram @anandthali',
};

const BILL = {
  id: 7, invoiceNumber: 'INV/26-27/000007', taxMode: 'None', taxNote: null, issuedAt: '2026-12-12T06:30:00Z', status: 'Paid',
  orderLabel: 'Takeaway', tokenNumber: 12, customerName: 'Asha', cashierName: 'Meena Patel', waiterName: null,
  itemsTotal: 100, discount: 0, taxableValue: 100, roundOff: 0, total: 100, amountDue: 0, printCount: 0, store: STORE,
  lines: [{ itemName: 'Masala Tea', options: null, quantity: 5, unitPrice: 20, amount: 100 }],
  taxSummary: [],
  payments: [{ id: 1, method: 'Cash', amount: 100, tendered: 100, change: 0 }],
};

const QR_WORDS = 'Scan to get this bill on your phone';
const follows = (first, second) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

function mockPrintApi({ bill = BILL, settings }) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => settings };
    if (url === '/api/bills/7') return { ok: true, status: 200, json: async () => bill };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderPrint = () => render(
  <MemoryRouter initialEntries={['/print/bill/7']}>
    <I18nProvider initialLang="en">
      <Routes>
        <Route path="/print/bill/:id" element={<PrintBillPage />} />
      </Routes>
    </I18nProvider>
  </MemoryRouter>
);

function mockPublicApi(data) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/public/bill/tok123') return { ok: true, status: 200, json: async () => data };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderPublic = () => render(
  <MemoryRouter initialEntries={['/bill/tok123']}>
    <I18nProvider initialLang="en">
      <Routes>
        <Route path="/bill/:token" element={<PublicBillPage />} />
      </Routes>
    </I18nProvider>
  </MemoryRouter>
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BILL1b2 bill header, logo and WhatsApp bill QR on the printed bill', () => {
  it('prints both header lines under the address', () => {
    render(<BillReceipt bill={BILL} />);
    const header = screen.getByTestId('bill-header');
    expect(header).toHaveTextContent('Open 8 am to 11 pm');
    expect(header).toHaveTextContent('Instagram @anandthali');
    expect(header).toHaveClass('receipt-header-text');
    expect(follows(screen.getByText('Station Road, Anand'), header)).toBe(true);
  });

  it('prints no header when the bill has none (negative)', () => {
    const { unmount } = render(<BillReceipt bill={{ ...BILL, store: { ...STORE, header: null } }} />);
    expect(screen.queryByTestId('bill-header')).not.toBeInTheDocument();
    unmount();
    const { header, ...oldStore } = STORE;
    render(<BillReceipt bill={{ ...BILL, store: oldStore }} />);
    expect(screen.queryByTestId('bill-header')).not.toBeInTheDocument();
    expect(header).toContain('Instagram');
  });

  it('prints the logo at the top, above the business name, only when given', () => {
    const { unmount } = render(<BillReceipt bill={BILL} logoUrl="/api/store/logo" />);
    const logo = screen.getByRole('img', { name: 'Logo' });
    expect(logo).toHaveAttribute('src', '/api/store/logo');
    expect(logo).toHaveClass('receipt-logo');
    expect(follows(logo, screen.getByText('Anand Thali House'))).toBe(true);
    unmount();
    render(<BillReceipt bill={BILL} />);
    expect(screen.queryByRole('img', { name: 'Logo' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('bill-logo')).not.toBeInTheDocument();
  });

  it('prints the WhatsApp bill QR with its words only when given', () => {
    const { unmount } = render(<BillReceipt bill={BILL} billQrUrl="/api/bills/7/bill-qr.svg?origin=x" />);
    expect(screen.getByRole('img', { name: QR_WORDS })).toHaveAttribute('src', '/api/bills/7/bill-qr.svg?origin=x');
    expect(screen.getByTestId('bill-link-qr')).toHaveTextContent(QR_WORDS);
    unmount();
    render(<BillReceipt bill={BILL} />);
    expect(screen.queryByTestId('bill-link-qr')).not.toBeInTheDocument();
    expect(screen.queryByText(QR_WORDS)).not.toBeInTheDocument();
  });

  it('prints the QR words and the logo name in Gujarati and Hindi', () => {
    const { unmount } = render(<BillReceipt bill={BILL} lang="gu" logoUrl="/api/store/logo" billQrUrl="/q.svg" />);
    expect(screen.getByText('આ બિલ તમારા ફોન પર મેળવવા સ્કેન કરો')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'લોગો' })).toBeInTheDocument();
    unmount();
    render(<BillReceipt bill={BILL} lang="hi" logoUrl="/api/store/logo" billQrUrl="/q.svg" />);
    expect(screen.getByText('यह बिल अपने फ़ोन पर पाने के लिए स्कैन करें')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'लोगो' })).toBeInTheDocument();
  });

  it('print page adds the logo and the bill link QR when the print settings say so', async () => {
    mockPrintApi({ settings: { paperWidth: 80, printLanguage: 'en', upiReady: false, logoOnBill: true, billQrOnBill: true } });
    renderPrint();
    expect(await screen.findByText('INV/26-27/000007', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', '/api/store/logo');
    expect(screen.getByRole('img', { name: QR_WORDS }))
      .toHaveAttribute('src', `/api/bills/7/bill-qr.svg?origin=${encodeURIComponent(window.location.origin)}`);
  });

  it('print page has no logo and no bill link QR when they are off (negative)', async () => {
    mockPrintApi({ settings: { paperWidth: 80, printLanguage: 'en', upiReady: false, logoOnBill: false, billQrOnBill: false } });
    renderPrint();
    expect(await screen.findByText('INV/26-27/000007', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Logo' })).not.toBeInTheDocument();
    expect(screen.queryByText(QR_WORDS)).not.toBeInTheDocument();
    expect(screen.getByTestId('bill-header')).toHaveTextContent('Open 8 am to 11 pm');
  });

  it('a void bill gets no bill link QR but keeps the logo (negative)', async () => {
    mockPrintApi({ bill: { ...BILL, status: 'Void' }, settings: { paperWidth: 80, printLanguage: 'en', upiReady: false, logoOnBill: true, billQrOnBill: true } });
    renderPrint();
    expect(await screen.findByText('VOID', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText(QR_WORDS)).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Logo' })).toBeInTheDocument();
  });

  it('the public bill page shows the logo from logoUrl and no bill link QR', async () => {
    mockPublicApi({ bill: BILL, paperWidth: 80, printLanguage: 'en', upiQrUrl: null, reviewQrUrl: null, feedbackToken: null, logoUrl: '/api/public/bill/tok123/logo' });
    renderPublic();
    expect(await screen.findByTestId('bill-receipt', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Logo' })).toHaveAttribute('src', '/api/public/bill/tok123/logo');
    expect(screen.getByTestId('bill-header')).toHaveTextContent('Instagram @anandthali');
    expect(screen.queryByText(QR_WORDS)).not.toBeInTheDocument();
  });

  it('the public bill page shows no logo without logoUrl (negative)', async () => {
    mockPublicApi({ bill: BILL, paperWidth: 80, printLanguage: 'en', upiQrUrl: null, reviewQrUrl: null, feedbackToken: null });
    renderPublic();
    expect(await screen.findByTestId('bill-receipt', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Logo' })).not.toBeInTheDocument();
  });
});
