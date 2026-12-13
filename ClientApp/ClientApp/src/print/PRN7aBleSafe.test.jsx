// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { sendBle, resetBle, chunkSizeOf, speedOf, rasterBands, restartAt, chooseBlePrinter, BLE_SERVICES, MAX_JOB_BYTES, PAUSE_MS } from './routes/ble';
import { imageBytes, BAND_ROWS, ESC, GS } from './escpos';
import { receiptBytes } from './receiptBytes';
import { getPrinter, setPrinter } from './printerSetting';
import { printDocument } from './directPrint';
import PrinterSetupWizard from './PrinterSetupWizard';

vi.mock('./directPrint', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, printDocument: vi.fn(async () => ({ ok: true, route: 'ble' })) };
});

// PRN7a (Mahesh, 13 Dec, BUG): from a phone over Bluetooth his 58 mm printer printed a long roll of symbols. 180-byte
// chunks without a response were dropped by the printer and a lost raster header printed picture bytes as text.
const UA_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function setNav(name, value) {
  Object.defineProperty(window.navigator, name, { value, configurable: true, writable: true });
}

function fakePrinter({ props = { write: true, writeWithoutResponse: true }, failAtWrite = null } = {}) {
  const writes = [];
  let count = 0;
  let failed = false;
  const record = async (data) => {
    count += 1;
    if (!failed && count === failAtWrite) { failed = true; throw new DOMException('GATT disconnected', 'NetworkError'); }
    writes.push(Array.from(data));
  };
  const characteristic = {
    properties: props,
    writeValueWithResponse: vi.fn(record),
    writeValueWithoutResponse: vi.fn(record),
    writeValue: vi.fn(record),
  };
  const gatt = {
    connected: false,
    connect: vi.fn(async () => { gatt.connected = true; return gatt; }),
    disconnect: vi.fn(() => { gatt.connected = false; }),
    getPrimaryService: vi.fn(async () => ({ getCharacteristic: vi.fn(async () => characteristic), getCharacteristics: vi.fn(async () => [characteristic]) })),
  };
  const device = { name: 'BT-58', gatt };
  return { bluetooth: { requestDevice: vi.fn(async () => device), getDevices: vi.fn(async () => [device]) }, gatt, characteristic, writes };
}

// A GS v 0 band of `rows` rows, 1 byte (8 dots) wide.
const band = (rows) => [GS, 0x76, 0x30, 0, 1, 0, rows, 0, ...Array(rows).fill(0xff)];
const pause = vi.fn(async () => {});
const wrap = (ui) => render(<I18nProvider><ToastProvider>{ui}</ToastProvider></I18nProvider>);

beforeEach(() => {
  resetBle();
  localStorage.clear();
  pause.mockClear();
  printDocument.mockClear();
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
});

afterEach(() => {
  cleanup();
  resetBle();
  delete window.navigator.bluetooth;
  delete window.navigator.userAgent;
  delete window.navigator.maxTouchPoints;
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('PRN7a safe Bluetooth sending', () => {
  it('no chunk is over 20 bytes at Safe, the default', async () => {
    const p = fakePrinter();
    setNav('bluetooth', p.bluetooth);
    await chooseBlePrinter();
    expect(speedOf(getPrinter())).toBe('safe');
    await sendBle(Uint8Array.from({ length: 333 }, (_, i) => i % 200), { setting: getPrinter(), pause });
    expect(Math.max(...p.writes.map((w) => w.length))).toBe(20);
    expect(p.writes.flat()).toHaveLength(333);
  });

  it('negative: an old saved chunk size of 180 (or 512) maps to Safe', () => {
    expect(chunkSizeOf({ chunkSize: 180 })).toBe(20);
    expect(chunkSizeOf({ chunkSize: 512 })).toBe(20);
    expect(speedOf({ chunkSize: 180 })).toBe('safe');
    expect(speedOf({ bleSpeed: 'warp' })).toBe('safe');
  });

  it('uses write with response when the printer has write', async () => {
    const p = fakePrinter();
    setNav('bluetooth', p.bluetooth);
    await chooseBlePrinter();
    await sendBle(new Uint8Array(45), { setting: getPrinter(), pause });
    expect(p.characteristic.writeValueWithResponse).toHaveBeenCalledTimes(3);
    expect(p.characteristic.writeValueWithoutResponse).not.toHaveBeenCalled();
  });

  it('without response only: pauses about 15 ms after every chunk', async () => {
    const p = fakePrinter({ props: { writeWithoutResponse: true } });
    setNav('bluetooth', p.bluetooth);
    await chooseBlePrinter();
    await sendBle(new Uint8Array(45), { setting: getPrinter(), pause });
    expect(p.characteristic.writeValueWithoutResponse).toHaveBeenCalledTimes(3);
    expect(pause).toHaveBeenCalledTimes(3);
    expect(pause).toHaveBeenCalledWith(PAUSE_MS);
    expect(PAUSE_MS).toBe(15);
  });

  it('pictures go in bands of at most 24 rows, every band with its own GS v 0 header', () => {
    const canvas = {
      width: 8,
      height: 50,
      getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(8 * 50 * 4).fill(0) }) }),
    };
    const bytes = imageBytes(canvas, 8);
    expect(BAND_ROWS).toBe(24);
    const bands = rasterBands(bytes);
    expect(bands.map((b) => b.end - b.start - 8)).toEqual([24, 24, 2]);
    for (const b of bands) {
      expect([bytes[b.start], bytes[b.start + 1], bytes[b.start + 2]]).toEqual([GS, 0x76, 0x30]);
      expect(bytes[b.start + 6]).toBeLessThanOrEqual(24);
    }
  });

  it('a job starts with ESC @ and ends with feed and cut', async () => {
    const bytes = await receiptBytes({ textLines: ['Test'], widthMm: 58, lang: 'en', textOnly: true });
    expect([bytes[0], bytes[1]]).toEqual([ESC, 0x40]);
    expect(Array.from(bytes.slice(-7))).toEqual([ESC, 0x64, 3, GS, 0x56, 0x42, 0x00]);
  });

  it('negative: a reconnect never resumes in the middle of a band', async () => {
    const data = Uint8Array.from([...band(24), ...band(24), ...band(24)]); // 3 bands of 32 bytes
    expect(restartAt(data, 40)).toBe(32);
    expect(restartAt(data, 32)).toBe(32);
    const p = fakePrinter({ failAtWrite: 3 }); // the chunk at byte 40, inside the second band
    setNav('bluetooth', p.bluetooth);
    await chooseBlePrinter();
    await sendBle(data, { setting: getPrinter(), pause });
    expect(p.writes[2].slice(0, 3)).toEqual([GS, 0x76, 0x30]);
    expect(p.writes.slice(2).flat()).toEqual(Array.from(data.slice(32)));
  });

  it('negative: a 70 KB job is refused with code tooBig and nothing is sent', async () => {
    const p = fakePrinter();
    setNav('bluetooth', p.bluetooth);
    await chooseBlePrinter();
    p.gatt.connect.mockClear();
    await expect(sendBle(new Uint8Array(70 * 1024), { setting: getPrinter(), pause })).rejects.toMatchObject({ code: 'tooBig' });
    expect(MAX_JOB_BYTES).toBe(64 * 1024);
    expect(p.writes).toHaveLength(0);
    expect(p.gatt.connect).not.toHaveBeenCalled();
  });

  it('BLE_SERVICES are unchanged', () => {
    expect(BLE_SERVICES).toHaveLength(4);
  });
});

describe('PRN7a setup helper: Did it print clearly? No', () => {
  it('first prints the test again at Bluetooth speed Safe, then shows the tips', async () => {
    setNav('userAgent', UA_WINDOWS);
    setNav('maxTouchPoints', 0);
    const p = fakePrinter();
    setNav('bluetooth', p.bluetooth);
    setPrinter({ bleSpeed: 'fast' });
    wrap(<PrinterSetupWizard open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Set up printer' });
    fireEvent.click(within(dialog).getByRole('radio', { name: /Bluetooth printer \(BLE\)/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose printer' }));
    const next = await within(dialog).findByRole('button', { name: 'Next' });
    await vi.waitFor(() => expect(next).toBeEnabled());
    fireEvent.click(next);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Print test' }));
    expect(await within(dialog).findByText('Did it print clearly?')).toBeInTheDocument();
    expect(printDocument).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'No' }));
    expect(await within(dialog).findByText('Printing the test again at Bluetooth speed Safe.')).toBeInTheDocument();
    await vi.waitFor(() => expect(printDocument).toHaveBeenCalledTimes(2));
    expect(getPrinter().bleSpeed).toBe('safe');
    expect(getPrinter().route).toBe('ble');
    await vi.waitFor(() => expect(within(dialog).getByRole('button', { name: 'No' })).toBeEnabled());
    fireEvent.click(within(dialog).getByRole('button', { name: 'No' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent(/Bluetooth speed Safe/);
    expect(within(dialog).getByRole('button', { name: 'Try another way' })).toBeInTheDocument();
    expect(printDocument).toHaveBeenCalledTimes(2);
  });
});
