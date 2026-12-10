// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PrinterSettingsCard from './PrinterSettingsCard';
import { getPrinter, setPrinter } from './printerSetting';

// PRN5b1: the Printer card offers the two auto-print boxes only when this device prints straight to a printer.
const ADDRESS = '00:11:22:33:44:55';

function fakeApp() {
  window.AioPrinter = { listPaired: vi.fn(() => JSON.stringify([{ name: 'E2E-58', address: ADDRESS }])), print: vi.fn(() => 'ok') };
}

function stubFetch() {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
}

const renderCard = () => render(<I18nProvider><ToastProvider><PrinterSettingsCard /></ToastProvider></I18nProvider>);

beforeEach(() => { localStorage.clear(); stubFetch(); });
afterEach(() => { cleanup(); delete window.AioPrinter; vi.unstubAllGlobals(); localStorage.clear(); });

describe('PRN5b1 auto-print boxes on the Printer card', () => {
  it('negative: with the browser print window the boxes are hidden and the card says why', () => {
    setPrinter({ route: 'browser', autoPrintBill: true });
    renderCard();
    expect(screen.getByText('Auto-print needs a printer set up on this device.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Print the bill as soon as it is paid')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Print the KOT as soon as the order is placed')).not.toBeInTheDocument();
  });

  it('with the app printer both boxes show, start unticked and are saved on this device', () => {
    fakeApp();
    setPrinter({ route: 'app', appPrinter: ADDRESS });
    renderCard();
    const bill = screen.getByLabelText('Print the bill as soon as it is paid');
    const kot = screen.getByLabelText('Print the KOT as soon as the order is placed');
    expect(bill).not.toBeChecked();
    expect(kot).not.toBeChecked();
    expect(screen.queryByText('Auto-print needs a printer set up on this device.')).not.toBeInTheDocument();
    fireEvent.click(bill);
    expect(getPrinter().autoPrintBill).toBe(true);
    expect(getPrinter().autoPrintKot).not.toBe(true);
    fireEvent.click(kot);
    expect(getPrinter().autoPrintKot).toBe(true);
    fireEvent.click(bill);
    expect(getPrinter().autoPrintBill).toBe(false);
  });
});
