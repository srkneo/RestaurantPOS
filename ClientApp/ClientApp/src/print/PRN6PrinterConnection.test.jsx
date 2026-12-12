// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PrinterSetupWizard from './PrinterSetupWizard';
import { connectionChoices, defaultChoice, routeForChoice, USB_PC, UNSURE } from './detectDevice';
import { getPrinter } from './printerSetting';
import { resetShopPc } from './routes/shopPc';
import { resetSerial } from './routes/serial';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }) }),
  })),
}));

// PRN6 (Mahesh, 13 Dec): on a PC the helper tried serial and Bluetooth before the print window although his SR588 is a
// USB printer installed in Windows. The first question is now how the printer is connected.
const UA = {
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
};

function setNav(name, value) {
  Object.defineProperty(window.navigator, name, { value, configurable: true, writable: true });
}

const wrap = (ui) => render(<I18nProvider><ToastProvider>{ui}</ToastProvider></I18nProvider>);
const realOpen = window.open;
let requestPort;
let requestDevice;
let opened;

beforeEach(() => {
  localStorage.clear();
  resetShopPc();
  resetSerial();
  setNav('userAgent', UA.windows);
  setNav('maxTouchPoints', 0);
  requestPort = vi.fn(async () => { throw new DOMException('No port selected by the user.', 'NotFoundError'); });
  requestDevice = vi.fn(async () => { throw new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError'); });
  setNav('serial', { requestPort, getPorts: vi.fn(async () => []) });
  setNav('bluetooth', { requestDevice });
  opened = [];
  window.open = vi.fn((url) => { opened.push(String(url)); return null; });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.open = realOpen;
  delete window.navigator.serial;
  delete window.navigator.bluetooth;
  delete window.navigator.userAgent;
  delete window.navigator.maxTouchPoints;
  localStorage.clear();
});

async function usbTestPrint(dialog) {
  fireEvent.click(within(dialog).getByRole('radio', { name: /USB cable to this computer/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Print test' }));
  expect(await within(dialog).findByText('Did it print clearly?', {}, { timeout: 5000 })).toBeInTheDocument();
}

describe('PRN6 connection choices', () => {
  it('a computer lists the Windows USB printer first and Not sure last; the highlight keeps the detectDevice order', () => {
    expect(connectionChoices({ kind: 'desktop' }, ['serial', 'ble', 'browser'])).toEqual([USB_PC, 'serial', 'ble', UNSURE]);
    expect(connectionChoices({ kind: 'desktop' }, ['browser'])).toEqual([USB_PC, UNSURE]);
    expect(connectionChoices({ kind: 'own-app' }, ['app', 'browser'])).toEqual(['app', 'browser', UNSURE]);
    expect(connectionChoices({ kind: 'ios' }, ['shop-pc', 'browser'])).toEqual(['shop-pc', 'browser', UNSURE]);
    expect(defaultChoice({ kind: 'desktop' }, ['serial', 'ble', 'browser'])).toBe('serial');
    expect(defaultChoice({ kind: 'desktop' }, ['browser'])).toBe(USB_PC);
    expect(defaultChoice({ kind: 'own-app' }, ['app', 'browser'])).toBe('app');
  });

  it('USB uses the print window; Not sure walks the old order; a named way uses itself', () => {
    expect(routeForChoice(USB_PC, ['serial', 'ble', 'browser'], 0)).toBe('browser');
    expect(routeForChoice(UNSURE, ['serial', 'ble', 'browser'], 0)).toBe('serial');
    expect(routeForChoice(UNSURE, ['serial', 'ble', 'browser'], 1)).toBe('ble');
    expect(routeForChoice(UNSURE, ['serial', 'ble', 'browser'], 9)).toBe('browser');
    expect(routeForChoice('ble', ['serial', 'ble', 'browser'], 0)).toBe('ble');
  });
});

describe('PRN6 Set up printer asks how the printer is connected', () => {
  it('on a Windows PC: USB cable first, Serial / COM port, Bluetooth, Not sure last; Serial stays highlighted', () => {
    wrap(<PrinterSetupWizard open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    expect(within(dialog).getByText('How is your printer connected?')).toBeInTheDocument();
    const radios = within(dialog).getAllByRole('radio');
    expect(radios[0]).toHaveAccessibleName(/USB cable to this computer \(printer installed in Windows\)/);
    expect(radios[radios.length - 1]).toHaveAccessibleName(/Not sure/);
    expect(within(dialog).getByRole('radio', { name: /Serial \/ COM port/ })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: /Serial \/ COM port/ })).toHaveAccessibleName(/Recommended for this device/);
    expect(within(dialog).getByRole('radio', { name: /Bluetooth printer \(BLE\)/ })).not.toBeChecked();
    expect(within(dialog).queryByRole('radio', { name: /Browser print window/ })).toBeNull();
  });

  it('USB cable goes straight to the test step with the print window and never opens the serial or Bluetooth chooser', async () => {
    const onClose = vi.fn();
    wrap(<PrinterSetupWizard open onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    fireEvent.click(within(dialog).getByRole('radio', { name: /USB cable to this computer/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(within(dialog).getByLabelText('Paper width')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Choose printer' })).toBeNull();
    expect(within(dialog).getByText(/Margins None/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Print test' }));
    expect(await within(dialog).findByText('Did it print clearly?', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(opened).toEqual(['/print/test?auto=1']);
    expect(requestPort).not.toHaveBeenCalled();
    expect(requestDevice).not.toHaveBeenCalled();
    expect(within(dialog).queryByLabelText('Print the bill as soon as it is paid')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, save' }));
    expect(getPrinter().route).toBe('browser');
    expect(onClose).toHaveBeenCalledWith(true);
  });

  it('Not sure keeps the old order: the serial port is tried first', () => {
    wrap(<PrinterSetupWizard open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    fireEvent.click(within(dialog).getByRole('radio', { name: /Not sure/ }));
    expect(within(dialog).getByText('We will try: Serial / COM port')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(within(dialog).getByRole('button', { name: 'Choose printer' })).toBeInTheDocument();
    expect(requestPort).not.toHaveBeenCalled();
  });

  it('No after a USB test shows the print window tips, and Try another way moves to the next choice', async () => {
    wrap(<PrinterSetupWizard open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    await usbTestPrint(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'No' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent(/kiosk-printing/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try another way' }));
    expect(within(dialog).getByRole('radio', { name: /Serial \/ COM port/ })).toBeChecked();
  });

  it('negative: iPhone shows no USB, serial or Bluetooth choice', () => {
    setNav('userAgent', UA.iphone);
    setNav('maxTouchPoints', 5);
    wrap(<PrinterSetupWizard open onClose={vi.fn()} />);
    expect(screen.queryByRole('radio', { name: /USB|Serial|Bluetooth/ })).toBeNull();
    expect(screen.getByText(/iPhone and iPad cannot print to Bluetooth printers from the browser/)).toBeInTheDocument();
  });

  it('negative: Cancel after a USB test print puts the earlier printer setting back', async () => {
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'serial', widthMm: 80, baud: 9600 }));
    const onClose = vi.fn();
    wrap(<PrinterSetupWizard open onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    await usbTestPrint(dialog);
    expect(getPrinter().route).toBe('browser');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledWith(false);
    expect(JSON.parse(localStorage.getItem('pos.printer'))).toEqual({ route: 'serial', widthMm: 80, baud: 9600 });
  });
});
