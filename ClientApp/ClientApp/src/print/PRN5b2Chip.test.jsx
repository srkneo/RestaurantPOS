// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PrinterStatusChip from './PrinterStatusChip';
import PrinterSetupWizard from './PrinterSetupWizard';
import { getPrinter, setPrinter, setPrinterStatus } from './printerSetting';
import { resetShopPc } from './routes/shopPc';
import { resetSerial } from './routes/serial';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }) }),
  })),
}));

// PRN5b2: printer status chip on the POS and the auto-print boxes in the Set up printer helper.
const ADDRESS = '00:11:22:33:44:55';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function setNav(name, value) {
  Object.defineProperty(window.navigator, name, { value, configurable: true, writable: true });
}

function fakeApp() {
  const app = { listPaired: vi.fn(() => JSON.stringify([{ name: 'E2E-58', address: ADDRESS }])), print: vi.fn(() => 'ok') };
  window.AioPrinter = app;
  return app;
}

function stubFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 58, printLanguage: 'en' }) };
    if (url === '/api/about') return { ok: true, json: async () => ({ productName: 'AllInOne POS' }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderChip = () => render(
  <MemoryRouter initialEntries={['/pos']}>
    <I18nProvider>
      <Routes>
        <Route path="/pos" element={<PrinterStatusChip />} />
        <Route path="/printer" element={<p>Printer card page</p>} />
      </Routes>
    </I18nProvider>
  </MemoryRouter>,
);

const wrap = (ui) => render(<I18nProvider><ToastProvider>{ui}</ToastProvider></I18nProvider>);
const chip = () => document.querySelector('.pos-printer-chip');

async function reachLastStep() {
  wrap(<PrinterSetupWizard open onClose={vi.fn()} />);
  const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
  fireEvent.change(within(dialog).getByLabelText('Choose a paired printer'), { target: { value: ADDRESS } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Print test' }));
  await within(dialog).findByText('Did it print clearly?');
  return dialog;
}

beforeEach(() => { localStorage.clear(); resetShopPc(); resetSerial(); stubFetch(); setNav('userAgent', WINDOWS); setNav('maxTouchPoints', 0); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete window.AioPrinter;
  delete window.navigator.userAgent;
  delete window.navigator.maxTouchPoints;
  localStorage.clear();
});

describe('PRN5b2 printer status chip on the POS', () => {
  it('negative: no chip before a printer is set up or with the browser print window', () => {
    renderChip();
    expect(chip()).toBeNull();
    cleanup();
    setPrinter({ route: 'browser' });
    setPrinterStatus(false);
    renderChip();
    expect(chip()).toBeNull();
    expect(screen.queryByText('Print failed')).toBeNull();
  });

  it('app printer: shows the paired printer name and a grey dot before the first print', () => {
    fakeApp();
    setPrinter({ route: 'app', appPrinter: ADDRESS });
    renderChip();
    const button = screen.getByRole('button', { name: 'E2E-58: Nothing printed yet on this device' });
    expect(button).toHaveAttribute('data-status', 'none');
    expect(screen.queryByText('Print failed')).toBeNull();
  });

  it('turns green after a good print and red with Print failed after a failed one, without reloading', () => {
    setPrinter({ route: 'ble', deviceName: 'BT-58' });
    renderChip();
    expect(screen.getByText('BT-58')).toBeInTheDocument();
    act(() => { setPrinterStatus(true); });
    expect(chip()).toHaveAttribute('data-status', 'ok');
    expect(chip()).toHaveAttribute('title', 'Last print worked');
    expect(screen.queryByText('Print failed')).toBeNull();
    act(() => { setPrinterStatus(false); });
    expect(chip()).toHaveAttribute('data-status', 'failed');
    expect(chip()).toHaveAttribute('title', 'Last print failed – tap to test');
    expect(screen.getByText('Print failed')).toBeInTheDocument();
  });

  it('shop PC shows the way of printing, USB shows the chosen port', () => {
    setPrinter({ route: 'shop-pc' });
    renderChip();
    expect(screen.getByText('Printer on the shop PC')).toBeInTheDocument();
    cleanup();
    localStorage.clear();
    setPrinter({ route: 'serial', serialLabel: 'USB printer 0416:5011' });
    renderChip();
    expect(screen.getByText('USB printer 0416:5011')).toBeInTheDocument();
  });

  it('tap opens the Printer card', () => {
    setPrinter({ route: 'ble', deviceName: 'BT-58' });
    setPrinterStatus(false);
    renderChip();
    fireEvent.click(chip());
    expect(screen.getByText('Printer card page')).toBeInTheDocument();
  });
});

describe('PRN5b2 auto-print boxes in the Set up printer helper', () => {
  it('negative: the boxes are not on the first step', () => {
    fakeApp();
    wrap(<PrinterSetupWizard open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    expect(within(dialog).queryByLabelText('Print the bill as soon as it is paid')).toBeNull();
    expect(within(dialog).queryByLabelText('Print the KOT as soon as the order is placed')).toBeNull();
  });

  it('the last step offers both boxes and Yes, save keeps the ticked one', async () => {
    fakeApp();
    const dialog = await reachLastStep();
    const bill = within(dialog).getByLabelText('Print the bill as soon as it is paid');
    const kot = within(dialog).getByLabelText('Print the KOT as soon as the order is placed');
    expect(bill).not.toBeChecked();
    expect(kot).not.toBeChecked();
    expect(within(dialog).getByText('You can change these later on the Printer card.')).toBeInTheDocument();
    fireEvent.click(bill);
    expect(bill).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, save' }));
    expect(getPrinter()).toMatchObject({ route: 'app', appPrinter: ADDRESS, autoPrintBill: true });
    expect(getPrinter().autoPrintKot).not.toBe(true);
  });

  it('the boxes start as this device already has them', async () => {
    fakeApp();
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'app', appPrinter: ADDRESS, autoPrintKot: true }));
    const dialog = await reachLastStep();
    expect(within(dialog).getByLabelText('Print the KOT as soon as the order is placed')).toBeChecked();
    expect(within(dialog).getByLabelText('Print the bill as soon as it is paid')).not.toBeChecked();
  });

  it('negative: Cancel after ticking a box puts the earlier setting back', async () => {
    fakeApp();
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'browser', widthMm: 80 }));
    const dialog = await reachLastStep();
    fireEvent.click(within(dialog).getByLabelText('Print the bill as soon as it is paid'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(JSON.parse(localStorage.getItem('pos.printer'))).toEqual({ route: 'browser', widthMm: 80 });
  });
});
