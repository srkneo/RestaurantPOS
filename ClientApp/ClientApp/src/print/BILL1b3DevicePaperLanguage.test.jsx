// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PrinterSettingsCard from './PrinterSettingsCard';
import { PrintBillPage } from './PrintPages';
import { deviceLayout, getPrinter, setPrinter } from './printerSetting';

// BILL1b3: a device may print with its own paper width and bill language (Printer on this device); without its own
// choice it prints with the shop's print settings. The browser print page uses the same choice as a direct printer.

const STORE = { restaurantName: 'Anand Thali House', address: 'Station Road, Anand' };

const BILL = {
  id: 7, invoiceNumber: 'INV/26-27/000007', taxMode: 'None', taxNote: null, issuedAt: '2026-12-12T06:30:00Z', status: 'Paid',
  orderLabel: 'Takeaway', tokenNumber: 12, customerName: 'Asha', cashierName: 'Meena Patel', waiterName: null,
  itemsTotal: 100, discount: 0, taxableValue: 100, roundOff: 0, total: 100, amountDue: 0, printCount: 0, store: STORE,
  lines: [{ itemName: 'Masala Tea', options: null, quantity: 5, unitPrice: 20, amount: 100 }],
  taxSummary: [],
  payments: [{ id: 1, method: 'Cash', amount: 100, tendered: 100, change: 0 }],
};

const SHOP = { paperWidth: 80, printLanguage: 'en', upiReady: false };

function mockPrintApi(settings = SHOP) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => settings };
    if (url === '/api/bills/7') return { ok: true, status: 200, json: async () => BILL };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderBillPrint = () => render(
  <MemoryRouter initialEntries={['/print/bill/7']}>
    <I18nProvider initialLang="en">
      <Routes>
        <Route path="/print/bill/:id" element={<PrintBillPage />} />
      </Routes>
    </I18nProvider>
  </MemoryRouter>
);

const renderCard = () => render(
  <MemoryRouter>
    <I18nProvider>
      <ToastProvider>
        <PrinterSettingsCard />
      </ToastProvider>
    </I18nProvider>
  </MemoryRouter>
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('BILL1b3 paper width and bill language per device', () => {
  it('keeps only English, Gujarati or Hindi as the device bill language (negative: anything else is dropped)', () => {
    expect(setPrinter({ lang: 'hi' }).lang).toBe('hi');
    expect(getPrinter().lang).toBe('hi');
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'browser', widthMm: 58, lang: 'fr' }));
    expect(getPrinter()).toEqual({ route: 'browser', widthMm: 58 });
    expect('lang' in getPrinter()).toBe(false);
    setPrinter({ lang: 'hi' });
    setPrinter({ lang: null });
    expect('lang' in getPrinter()).toBe(false);
    expect(getPrinter().widthMm).toBe(58);
  });

  it('uses the device paper width and language first, then the shop setting for each one on its own', () => {
    expect(deviceLayout({ paperWidth: 80, printLanguage: 'en' }, { route: 'browser', widthMm: 58, lang: 'gu' })).toEqual({ widthMm: 58, lang: 'gu' });
    expect(deviceLayout({ paperWidth: 80, printLanguage: 'hi' }, { route: 'browser', widthMm: 58 })).toEqual({ widthMm: 58, lang: 'hi' });
    expect(deviceLayout({ paperWidth: 58, printLanguage: 'en' }, { route: 'browser', widthMm: null, lang: 'hi' })).toEqual({ widthMm: 58, lang: 'hi' });
    expect(deviceLayout(undefined, { route: 'browser', widthMm: null })).toEqual({ widthMm: 80, lang: 'en' });
    setPrinter({ widthMm: 58, lang: 'hi' });
    expect(deviceLayout({ paperWidth: 80, printLanguage: 'en' })).toEqual({ widthMm: 58, lang: 'hi' });
  });

  it('saves the bill language on this device and goes back to the shop setting', () => {
    renderCard();
    const select = screen.getByLabelText('Bill language on this device');
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent))
      .toEqual(['Use the shop setting', 'English', 'Gujarati', 'Hindi']);
    expect(select).toHaveValue('');
    fireEvent.change(select, { target: { value: 'hi' } });
    expect(JSON.parse(localStorage.getItem('pos.printer')).lang).toBe('hi');
    expect(select).toHaveValue('hi');
    fireEvent.change(select, { target: { value: '' } });
    expect(getPrinter().lang).toBeUndefined();
    expect(select).toHaveValue('');
    expect(screen.getByText('This choice is saved on this device only.')).toBeInTheDocument();
  });

  it('prints the bill on 58 mm in Hindi when this device says so, although the shop prints 80 mm in English', async () => {
    setPrinter({ widthMm: 58, lang: 'hi' });
    mockPrintApi();
    renderBillPrint();
    const receipt = await screen.findByTestId('bill-receipt', {}, { timeout: 5000 });
    expect(receipt).toHaveClass('receipt-58');
    expect(screen.getByText('बिल नं.')).toBeInTheDocument();
    expect(screen.queryByText('Bill No')).not.toBeInTheDocument();
  });

  it('prints with the shop setting when this device has no choice of its own (negative)', async () => {
    mockPrintApi();
    renderBillPrint();
    const receipt = await screen.findByTestId('bill-receipt', {}, { timeout: 5000 });
    expect(receipt).toHaveClass('receipt-80');
    expect(screen.getByText('Bill No')).toBeInTheDocument();
    expect(screen.queryByText('बिल नं.')).not.toBeInTheDocument();
  });

  it('mixes them: the shop paper width with the device language', async () => {
    setPrinter({ lang: 'gu' });
    mockPrintApi({ paperWidth: 58, printLanguage: 'en', upiReady: false });
    renderBillPrint();
    const receipt = await screen.findByTestId('bill-receipt', {}, { timeout: 5000 });
    expect(receipt).toHaveClass('receipt-58');
    expect(screen.getByText('બિલ નં.')).toBeInTheDocument();
  });

  it('prints 58 mm bills compact: smaller margins and QR codes', () => {
    const css = readFileSync(resolve(__dirname, 'print.css'), 'utf8');
    expect(css).toContain('.receipt-58 { padding: 2mm 2mm; line-height: 1.25; }');
    expect(css).toContain('.receipt-58 .receipt-line { margin: 1mm 0; }');
    expect(css).toContain('.receipt-58 .receipt-qr { width: 26mm; height: 26mm; margin: 1mm auto; }');
    expect(css).not.toContain('width: 30mm');
  });
});
