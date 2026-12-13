// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PrinterSettingsCard from './PrinterSettingsCard';
import { printDocument } from './directPrint';
import { getPrinter, setPrinter } from './printerSetting';
import { resetBle } from './routes/ble';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }) }),
  })),
}));

function setBluetooth(value) {
  Object.defineProperty(window.navigator, 'bluetooth', { value, configurable: true, writable: true });
}

// PRN2: the Printer on this device card offers Bluetooth (BLE) only where Web Bluetooth exists.
function fakeBluetooth(name = 'BT-58') {
  const device = { name, gatt: { connected: false, connect: vi.fn(), disconnect: vi.fn() } };
  return { requestDevice: vi.fn(async () => device), getDevices: vi.fn(async () => []) };
}

const renderCard = () => render(<I18nProvider><ToastProvider><PrinterSettingsCard /></ToastProvider></I18nProvider>);

beforeEach(() => { resetBle(); localStorage.clear(); });
afterEach(() => { cleanup(); resetBle(); delete window.navigator.bluetooth; vi.unstubAllGlobals(); localStorage.clear(); });

describe('Printer on this device: Bluetooth (BLE)', () => {
  it('lists Bluetooth printer (BLE) when the browser has Web Bluetooth', () => {
    setBluetooth(fakeBluetooth());
    renderCard();
    const select = screen.getByLabelText('Print with');
    expect(within(select).getByRole('option', { name: 'Bluetooth printer (BLE)' })).toBeInTheDocument();
  });

  it('does not list it without Web Bluetooth (iPhone, Firefox)', () => {
    setBluetooth(undefined);
    renderCard();
    const select = screen.getByLabelText('Print with');
    expect(within(select).queryByRole('option', { name: 'Bluetooth printer (BLE)' })).not.toBeInTheDocument();
  });

  it('Choose printer saves and shows the printer name; Bluetooth speed is saved on this device', async () => {
    const bt = fakeBluetooth('SHREYANS-588');
    setBluetooth(bt);
    renderCard();
    fireEvent.change(screen.getByLabelText('Print with'), { target: { value: 'ble' } });
    expect(screen.getByText(/Works with printers that support Bluetooth LE/)).toBeInTheDocument();
    expect(screen.getByText('No Bluetooth printer chosen. Tap Choose printer.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose printer' }));
    expect(await screen.findByText('Printer: SHREYANS-588')).toBeInTheDocument();
    expect(getPrinter()).toMatchObject({ route: 'ble', deviceName: 'SHREYANS-588' });
    expect(screen.getByLabelText('Bluetooth speed')).toHaveValue('safe');
    fireEvent.change(screen.getByLabelText('Bluetooth speed'), { target: { value: 'normal' } });
    expect(getPrinter().bleSpeed).toBe('normal');
    expect(screen.queryByLabelText('Chunk size')).toBeNull();
  });

  it('closing the Bluetooth list without choosing changes nothing and shows no error', async () => {
    const bt = fakeBluetooth();
    bt.requestDevice = vi.fn(async () => { throw new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError'); });
    setBluetooth(bt);
    renderCard();
    fireEvent.change(screen.getByLabelText('Print with'), { target: { value: 'ble' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose printer' }));
    await Promise.resolve();
    expect(getPrinter().deviceName).toBeUndefined();
    expect(screen.queryByText('Could not print. Check the printer is on and paired.')).not.toBeInTheDocument();
  });

  it('printing with BLE chosen but no printer picked shows "No Bluetooth printer chosen" with Use print window', async () => {
    const bt = fakeBluetooth();
    setBluetooth(bt);
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 58, printLanguage: 'en' }) };
      if (url === '/api/about') return { ok: true, json: async () => ({ productName: 'AllInOne POS' }) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    setPrinter({ route: 'ble' });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k });
    expect(res.ok).toBe(false);
    expect(showToast).toHaveBeenCalledWith('No Bluetooth printer chosen. Tap Choose printer.', 'error', expect.objectContaining({ label: 'Use print window' }));
  });
});
