// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { detectDevice, recommendedRoutes } from './detectDevice';
import PrinterSetupWizard from './PrinterSetupWizard';
import PrinterSetupBanner, { shouldShowPrinterBanner, HIDE_KEY } from './PrinterSetupBanner';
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

// PRN5a: set up printer helper and the POS banner.
const UA = {
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  ipados: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
};

function setNav(name, value) {
  Object.defineProperty(window.navigator, name, { value, configurable: true, writable: true });
}

function fakeApp(result = 'ok') {
  const app = { listPaired: vi.fn(() => JSON.stringify([{ name: 'SHREYANS-588', address: '00:11:22:33:44:55' }])), print: vi.fn(() => result) };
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

const wrap = (ui) => render(<I18nProvider><ToastProvider>{ui}</ToastProvider></I18nProvider>);

beforeEach(() => { localStorage.clear(); resetShopPc(); resetSerial(); setNav('userAgent', UA.windows); setNav('maxTouchPoints', 0); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete window.AioPrinter;
  delete window.navigator.serial;
  delete window.navigator.bluetooth;
  delete window.navigator.userAgent;
  delete window.navigator.maxTouchPoints;
  localStorage.clear();
});

describe('PRN5a detectDevice and recommendedRoutes', () => {
  it('tells Android, iPhone, iPadOS (Mac UA with touch), Windows and our own app apart', () => {
    expect(detectDevice({ userAgent: UA.android, bluetooth: {} }, {}).kind).toBe('android');
    expect(detectDevice({ userAgent: UA.iphone }, {}).kind).toBe('ios');
    expect(detectDevice({ userAgent: UA.ipados, maxTouchPoints: 5 }, {}).kind).toBe('ios');
    expect(detectDevice({ userAgent: UA.ipados, maxTouchPoints: 0 }, {}).kind).toBe('desktop');
    const win = detectDevice({ userAgent: UA.windows, serial: {}, usb: {} }, {});
    expect(win).toEqual({ kind: 'desktop', hasBluetooth: false, hasSerial: true, hasUsb: true });
    expect(detectDevice({ userAgent: UA.android }, { AioPrinter: {} }).kind).toBe('own-app');
  });

  it('keeps only routes this device has, best first, browser always last', () => {
    expect(recommendedRoutes({ kind: 'android' }, ['browser', 'android-app', 'ble'])).toEqual(['ble', 'android-app', 'browser']);
    expect(recommendedRoutes({ kind: 'desktop' }, ['browser', 'serial', 'ble', 'shop-pc'])).toEqual(['serial', 'ble', 'shop-pc', 'browser']);
    expect(recommendedRoutes({ kind: 'ios' }, ['browser', 'ble'])).toEqual(['browser']);
    expect(recommendedRoutes({ kind: 'own-app' }, ['browser', 'app'])).toEqual(['app', 'browser']);
  });
});

describe('PRN5a Set up printer', () => {
  it('in our app: recommended app printer, choose a paired printer, test print, Yes saves', async () => {
    const app = fakeApp();
    stubFetch();
    const onClose = vi.fn();
    wrap(<PrinterSetupWizard open onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    expect(within(dialog).getByText('Recommended for this device')).toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: /This app's printer/ })).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.change(within(dialog).getByLabelText('Choose a paired printer'), { target: { value: '00:11:22:33:44:55' } });
    expect(within(dialog).getByText('Printer: SHREYANS-588')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.change(within(dialog).getByLabelText('Paper width'), { target: { value: '58' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Print test' }));
    expect(await within(dialog).findByText('Did it print clearly?')).toBeInTheDocument();
    expect(app.print).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, save' }));
    expect(onClose).toHaveBeenCalledWith(true);
    expect(getPrinter()).toMatchObject({ route: 'app', appPrinter: '00:11:22:33:44:55', widthMm: 58 });
    expect(await screen.findByText('Printer ready. Print bill now prints with one click.')).toBeInTheDocument();
  });

  it('No shows tips, and Try another way selects the next route', async () => {
    fakeApp();
    stubFetch();
    wrap(<PrinterSetupWizard open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.change(within(dialog).getByLabelText('Choose a paired printer'), { target: { value: '00:11:22:33:44:55' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Print test' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'No' }));
    expect(within(dialog).getByRole('button', { name: 'Try another way' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try another way' }));
    expect(within(dialog).getByRole('radio', { name: /Browser print window/ })).toBeChecked();
  });

  it('a printer list closed without choosing shows the no-printer message', async () => {
    setNav('serial', { requestPort: vi.fn(async () => { throw new DOMException('No port selected by the user.', 'NotFoundError'); }), getPorts: vi.fn(async () => []) });
    wrap(<PrinterSetupWizard open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    // PRN6: the helper names this choice Serial / COM port (USB printers installed in Windows have their own choice).
    expect(within(dialog).getByRole('radio', { name: /Serial \/ COM port/ })).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose printer' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No printer chosen. Check it is on and close by.');
    expect(within(dialog).getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('Cancel puts the earlier setting back', async () => {
    fakeApp();
    stubFetch();
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'browser', widthMm: 80 }));
    const onClose = vi.fn();
    wrap(<PrinterSetupWizard open onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.change(within(dialog).getByLabelText('Choose a paired printer'), { target: { value: '00:11:22:33:44:55' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Print test' }));
    await within(dialog).findByText('Did it print clearly?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledWith(false);
    expect(JSON.parse(localStorage.getItem('pos.printer'))).toEqual({ route: 'browser', widthMm: 80 });
  });

  it('iPhone with only the print window: explains it and saves the print window', () => {
    setNav('userAgent', UA.iphone);
    const onClose = vi.fn();
    wrap(<PrinterSetupWizard open onClose={onClose} />);
    expect(screen.getByText(/iPhone and iPad cannot print to Bluetooth printers from the browser/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(getPrinter().route).toBe('browser');
    expect(onClose).toHaveBeenCalledWith(true);
  });
});

describe('PRN5a POS banner', () => {
  const own = { kind: 'own-app' };

  it('shows for the till when a direct printer exists and none is set up; not for waiter or kitchen', () => {
    expect(shouldShowPrinterBanner({ roles: ['cashier'], device: own, availableNames: ['browser', 'app'] })).toBe(true);
    expect(shouldShowPrinterBanner({ roles: ['admin'], device: own, availableNames: ['browser', 'app'], setting: { route: 'browser' } })).toBe(true);
    expect(shouldShowPrinterBanner({ roles: ['admin'], device: own, availableNames: ['browser', 'app'], setting: { route: 'app' } })).toBe(false);
    expect(shouldShowPrinterBanner({ roles: ['waiter'], device: own, availableNames: ['browser', 'app'] })).toBe(false);
    expect(shouldShowPrinterBanner({ roles: ['kitchen'], device: own, availableNames: ['browser', 'app'] })).toBe(false);
  });

  it('never on an iPhone that has only the print window', () => {
    expect(shouldShowPrinterBanner({ roles: ['admin'], device: { kind: 'ios' }, availableNames: ['browser', 'ble'] })).toBe(false);
  });

  it('Not now hides it on this device for 30 days', () => {
    fakeApp();
    const now = new Date('2026-12-09T10:00:00Z').getTime();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    wrap(<PrinterSetupBanner roles={['cashier']} />);
    const banner = screen.getByTestId('printer-banner');
    expect(within(banner).getByText('Print bills with one click.')).toBeInTheDocument();
    fireEvent.click(within(banner).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByTestId('printer-banner')).not.toBeInTheDocument();
    expect(Number(localStorage.getItem(HIDE_KEY))).toBe(now + 30 * 24 * 60 * 60 * 1000);
    cleanup();
    vi.setSystemTime(now + 29 * 24 * 60 * 60 * 1000);
    wrap(<PrinterSetupBanner roles={['cashier']} />);
    expect(screen.queryByTestId('printer-banner')).not.toBeInTheDocument();
    cleanup();
    vi.setSystemTime(now + 31 * 24 * 60 * 60 * 1000);
    wrap(<PrinterSetupBanner roles={['cashier']} />);
    expect(screen.getByTestId('printer-banner')).toBeInTheDocument();
  });

  it('Set up printer opens the helper', async () => {
    fakeApp();
    wrap(<PrinterSetupBanner roles={['manager']} />);
    fireEvent.click(within(screen.getByTestId('printer-banner')).getByRole('button', { name: 'Set up printer' }));
    expect(screen.getByRole('dialog', { name: 'Set up printer' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('radio', { name: /This app's printer/ })).toBeChecked());
  });
});
