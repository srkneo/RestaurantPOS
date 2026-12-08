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
import { resetSerial } from './routes/serial';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }) }),
  })),
}));

function setNav(name, value) {
  Object.defineProperty(window.navigator, name, { value, configurable: true, writable: true });
}

// PRN3: the Printer on this device card offers "USB or Bluetooth printer on this computer" on desktops.
function fakeSerial() {
  const port = { writable: null, getInfo: () => ({ usbVendorId: 0x0416, usbProductId: 0x5011 }), open: vi.fn(), close: vi.fn() };
  return { requestPort: vi.fn(async () => port), getPorts: vi.fn(async () => []) };
}

function stubFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 58, printLanguage: 'en' }) };
    if (url === '/api/about') return { ok: true, json: async () => ({ productName: 'AllInOne POS' }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const ROUTE = 'USB or Bluetooth printer on this computer';
const renderCard = () => render(<I18nProvider><ToastProvider><PrinterSettingsCard /></ToastProvider></I18nProvider>);

beforeEach(() => { resetSerial(); localStorage.clear(); });
afterEach(() => {
  cleanup();
  resetSerial();
  delete window.navigator.serial;
  delete window.navigator.usb;
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Printer on this device: USB or Bluetooth printer on this computer', () => {
  it('lists the route when the browser has Web Serial', () => {
    setNav('serial', fakeSerial());
    renderCard();
    expect(within(screen.getByLabelText('Print with')).getByRole('option', { name: ROUTE })).toBeInTheDocument();
  });

  it('does not list it without Web Serial and WebUSB', () => {
    renderCard();
    expect(within(screen.getByLabelText('Print with')).queryByRole('option', { name: ROUTE })).not.toBeInTheDocument();
  });

  it('Choose printer saves and shows the printer; speed is saved on this device', async () => {
    setNav('serial', fakeSerial());
    renderCard();
    fireEvent.change(screen.getByLabelText('Print with'), { target: { value: 'serial' } });
    expect(screen.getByText(/Bluetooth printers must be paired in the computer's Bluetooth settings first/)).toBeInTheDocument();
    expect(screen.getByText('No printer chosen on this computer. Tap Choose printer.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose printer' }));
    expect(await screen.findByText('Printer: USB printer 0416:5011')).toBeInTheDocument();
    expect(getPrinter()).toMatchObject({ route: 'serial', serialLabel: 'USB printer 0416:5011' });
    fireEvent.change(screen.getByLabelText('Speed (baud)'), { target: { value: '19200' } });
    expect(getPrinter().baud).toBe(19200);
  });

  it('closing the port list without choosing changes nothing', async () => {
    const serial = fakeSerial();
    serial.requestPort = vi.fn(async () => { throw new DOMException('No port selected by the user.', 'NotFoundError'); });
    setNav('serial', serial);
    renderCard();
    fireEvent.change(screen.getByLabelText('Print with'), { target: { value: 'serial' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose printer' }));
    await Promise.resolve();
    expect(getPrinter().serialLabel).toBeUndefined();
    expect(screen.queryByText('Could not print. Check the printer is on and paired.')).not.toBeInTheDocument();
  });

  it('printing with no printer chosen shows "No printer chosen on this computer" with Use print window', async () => {
    setNav('serial', fakeSerial());
    stubFetch();
    setPrinter({ route: 'serial' });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k });
    expect(res.ok).toBe(false);
    expect(showToast).toHaveBeenCalledWith('No printer chosen on this computer. Tap Choose printer.', 'error', expect.objectContaining({ label: 'Use print window' }));
  });

  it('a USB printer held by its Windows driver points to the print window', async () => {
    const dev = {
      vendorId: 1, productId: 2, productName: 'POS-58', opened: false, configuration: null,
      configurations: [{ interfaces: [{ interfaceNumber: 0, alternates: [{ interfaceClass: 7, endpoints: [{ direction: 'out', type: 'bulk', endpointNumber: 2 }] }] }] }],
      open: vi.fn(async () => { dev.opened = true; }),
      close: vi.fn(),
      selectConfiguration: vi.fn(async () => { dev.configuration = dev.configurations[0]; }),
      claimInterface: vi.fn(async () => { throw new DOMException('Unable to claim interface.', 'NetworkError'); }),
      transferOut: vi.fn(),
    };
    setNav('usb', { requestDevice: vi.fn(async () => dev), getDevices: vi.fn(async () => [dev]) });
    stubFetch();
    setPrinter({ route: 'serial', serialKind: 'usb', serialLabel: 'POS-58' });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k });
    expect(res.ok).toBe(false);
    expect(showToast).toHaveBeenCalledWith(
      'Windows is using this USB printer. Use the print window, or pick a USB-serial printer.',
      'error',
      expect.objectContaining({ label: 'Use print window' }),
    );
  });
});
