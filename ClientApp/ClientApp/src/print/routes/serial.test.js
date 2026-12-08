// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  serialRoute, chooseSerialPrinter, sendSerialRoute, resetSerial, isSerialAvailable,
  SERIAL_CHUNK, USB_CHUNK, IDLE_MS, baudOf, portLabel,
} from './serial';
import { getPrinter, setPrinter } from '../printerSetting';

function setNav(name, value) {
  Object.defineProperty(window.navigator, name, { value, configurable: true, writable: true });
}
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

// PRN3: Web Serial port that records every write, opens and closes.
function fakePort({ usbVendorId = 0x0416, usbProductId = 0x5011, failWrite = false } = {}) {
  const writes = [];
  const port = {
    writable: null,
    opened: [],
    getInfo: () => (usbVendorId == null ? {} : { usbVendorId, usbProductId }),
    open: vi.fn(async (opts) => {
      port.opened.push(opts);
      port.writable = {
        getWriter: () => ({
          write: vi.fn(async (chunk) => {
            if (failWrite) throw new DOMException('device lost', 'NetworkError');
            writes.push(chunk.length);
          }),
          releaseLock: vi.fn(),
        }),
      };
    }),
    close: vi.fn(async () => { port.writable = null; }),
  };
  return { port, writes };
}

function fakeSerial(port, granted = []) {
  return { requestPort: vi.fn(async () => port), getPorts: vi.fn(async () => granted) };
}

// PRN3: WebUSB printer-class device (interface class 7, bulk OUT endpoint 2).
function fakeUsbDevice({ claimFails = false, interfaceClass = 7 } = {}) {
  const transfers = [];
  const dev = {
    vendorId: 0x0fe6,
    productId: 0x811e,
    productName: 'POS-58',
    opened: false,
    configuration: null,
    configurations: [{
      interfaces: [{
        interfaceNumber: 0,
        alternates: [{ interfaceClass, endpoints: [{ direction: 'in', type: 'bulk', endpointNumber: 1 }, { direction: 'out', type: 'bulk', endpointNumber: 2 }] }],
      }],
    }],
    open: vi.fn(async () => { dev.opened = true; }),
    close: vi.fn(async () => { dev.opened = false; }),
    selectConfiguration: vi.fn(async () => { dev.configuration = dev.configurations[0]; }),
    claimInterface: vi.fn(async () => { if (claimFails) throw new DOMException('Unable to claim interface.', 'NetworkError'); }),
    transferOut: vi.fn(async (ep, data) => { transfers.push([ep, data.length]); return { status: 'ok' }; }),
  };
  return { dev, transfers };
}

beforeEach(() => {
  resetSerial();
  localStorage.clear();
  setNav('userAgent', DESKTOP_UA);
  setNav('userAgentData', undefined);
});
afterEach(() => {
  resetSerial();
  delete window.navigator.serial;
  delete window.navigator.usb;
  delete window.navigator.userAgent;
  delete window.navigator.userAgentData;
  vi.useRealTimers();
  localStorage.clear();
});

describe('PRN3 USB or Bluetooth printer on this computer', () => {
  it('is offered on a desktop with Web Serial or WebUSB, and hidden when both are missing', () => {
    setNav('serial', fakeSerial(fakePort().port));
    expect(isSerialAvailable()).toBe(true);
    delete window.navigator.serial;
    setNav('usb', { requestDevice: vi.fn(), getDevices: vi.fn() });
    expect(isSerialAvailable()).toBe(true);
    delete window.navigator.usb;
    expect(isSerialAvailable()).toBe(false);
    expect(serialRoute.available()).toBe(false);
    expect(serialRoute.wants).toBe('bytes');
  });

  it('is never offered on an Android phone even though WebUSB exists there', () => {
    setNav('userAgent', ANDROID_UA);
    setNav('usb', { requestDevice: vi.fn(), getDevices: vi.fn() });
    expect(isSerialAvailable()).toBe(false);
  });

  it('Choose printer saves a USB label, or "Bluetooth printer" for a paired Bluetooth port', async () => {
    setNav('serial', fakeSerial(fakePort().port));
    expect(await chooseSerialPrinter()).toBe('USB printer 0416:5011');
    expect(getPrinter()).toMatchObject({ serialKind: 'serial', serialLabel: 'USB printer 0416:5011' });
    resetSerial();
    setNav('serial', fakeSerial(fakePort({ usbVendorId: null }).port));
    expect(await chooseSerialPrinter()).toBe('Bluetooth printer');
    expect(portLabel({})).toBe('Bluetooth printer');
  });

  it('after a reload getPorts finds the saved port without a picker, opens it at the saved speed and writes 4 KB chunks in order', async () => {
    const { port, writes } = fakePort();
    const serial = fakeSerial(port, [fakePort({ usbVendorId: 0x1a86 }).port, port]);
    setNav('serial', serial);
    setPrinter({ route: 'serial', serialKind: 'serial', serialLabel: 'USB printer 0416:5011', baud: 115200 });
    const bytes = new Uint8Array(SERIAL_CHUNK * 2 + 100).fill(7);
    await sendSerialRoute(bytes, { setting: getPrinter() });
    expect(serial.requestPort).not.toHaveBeenCalled();
    expect(port.opened).toEqual([{ baudRate: 115200 }]);
    expect(writes).toEqual([SERIAL_CHUNK, SERIAL_CHUNK, 100]);
  });

  it('keeps the port open for the next print and closes it 60 s after the last one', async () => {
    vi.useFakeTimers();
    const { port } = fakePort();
    setNav('serial', fakeSerial(port, [port]));
    setPrinter({ route: 'serial', serialKind: 'serial', serialLabel: 'USB printer 0416:5011' });
    await sendSerialRoute(new Uint8Array(10), { setting: getPrinter() });
    await sendSerialRoute(new Uint8Array(10), { setting: getPrinter() });
    expect(port.open).toHaveBeenCalledTimes(1);
    expect(port.opened[0]).toEqual({ baudRate: 9600 });
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000);
    expect(port.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(port.close).toHaveBeenCalledTimes(1);
  });

  it('no saved printer: fails with code serialNotFound', async () => {
    setNav('serial', fakeSerial(fakePort().port, []));
    setPrinter({ route: 'serial' });
    await expect(sendSerialRoute(new Uint8Array(4), { setting: getPrinter() })).rejects.toMatchObject({ code: 'serialNotFound' });
  });

  it('a write error is passed on so the print falls back to the print window toast', async () => {
    const { port } = fakePort({ failWrite: true });
    setNav('serial', fakeSerial(port, [port]));
    setPrinter({ route: 'serial', serialKind: 'serial', serialLabel: 'USB printer 0416:5011' });
    await expect(sendSerialRoute(new Uint8Array(4), { setting: getPrinter() })).rejects.toThrow();
  });

  it('WebUSB: chooses a printer-class device, claims interface 0 and sends 16 KB chunks to the bulk OUT endpoint', async () => {
    const { dev, transfers } = fakeUsbDevice();
    const usb = { requestDevice: vi.fn(async () => dev), getDevices: vi.fn(async () => [dev]) };
    setNav('usb', usb);
    expect(await chooseSerialPrinter()).toBe('POS-58');
    expect(usb.requestDevice).toHaveBeenCalledWith({ filters: [{ classCode: 7 }] });
    expect(getPrinter()).toMatchObject({ serialKind: 'usb', serialLabel: 'POS-58' });
    await sendSerialRoute(new Uint8Array(USB_CHUNK + 5), { setting: getPrinter() });
    expect(dev.selectConfiguration).toHaveBeenCalledWith(1);
    expect(dev.claimInterface).toHaveBeenCalledWith(0);
    expect(transfers).toEqual([[2, USB_CHUNK], [2, 5]]);
  });

  it('WebUSB claim failure (Windows driver holds the printer) fails with code usbBusy', async () => {
    const { dev } = fakeUsbDevice({ claimFails: true });
    setNav('usb', { requestDevice: vi.fn(async () => dev), getDevices: vi.fn(async () => [dev]) });
    setPrinter({ route: 'serial', serialKind: 'usb', serialLabel: 'POS-58' });
    await expect(sendSerialRoute(new Uint8Array(4), { setting: getPrinter() })).rejects.toMatchObject({ code: 'usbBusy' });
    expect(dev.transferOut).not.toHaveBeenCalled();
  });

  it('a USB device without a printer interface fails with code usbBusy', async () => {
    const { dev } = fakeUsbDevice({ interfaceClass: 255 });
    setNav('usb', { requestDevice: vi.fn(async () => dev), getDevices: vi.fn(async () => [dev]) });
    setPrinter({ route: 'serial', serialKind: 'usb', serialLabel: 'POS-58' });
    await expect(sendSerialRoute(new Uint8Array(4), { setting: getPrinter() })).rejects.toMatchObject({ code: 'usbBusy' });
  });

  it('speed falls back to 9600 for a missing or unknown value', () => {
    expect(baudOf({})).toBe(9600);
    expect(baudOf({ baud: 1234 })).toBe(9600);
    expect(baudOf({ baud: '38400' })).toBe(38400);
  });
});
