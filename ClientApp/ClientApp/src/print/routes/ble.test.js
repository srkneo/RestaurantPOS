// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { bleRoute, chooseBlePrinter, sendBle, resetBle, BLE_SERVICES, IDLE_MS, isBleAvailable } from './ble';
import { getPrinter, setPrinter } from '../printerSetting';

function setBluetooth(value) {
  Object.defineProperty(window.navigator, 'bluetooth', { value, configurable: true, writable: true });
}

// PRN2: Web Bluetooth route with a fake navigator.bluetooth that records every write.
function fakePrinter({ serviceUuid = BLE_SERVICES[0].service, withoutResponse = true, failAtWrite = null, failTimes = 1, name = 'BT-58' } = {}) {
  const writes = [];
  let writeCount = 0;
  let failuresLeft = failAtWrite == null ? 0 : failTimes;
  const characteristic = {
    properties: withoutResponse ? { writeWithoutResponse: true, write: true } : { write: true },
    writeValueWithoutResponse: vi.fn(async (data) => {
      writeCount += 1;
      if (failuresLeft > 0 && writeCount === failAtWrite) { failuresLeft -= 1; writeCount -= 1; throw new DOMException('GATT disconnected', 'NetworkError'); }
      writes.push(Array.from(data));
    }),
    writeValue: vi.fn(async (data) => { writes.push(Array.from(data)); }),
  };
  const services = new Map([[serviceUuid, { getCharacteristic: vi.fn(async () => characteristic), getCharacteristics: vi.fn(async () => [characteristic]) }]]);
  const gatt = {
    connected: false,
    connect: vi.fn(async () => { gatt.connected = true; return gatt; }),
    disconnect: vi.fn(() => { gatt.connected = false; }),
    getPrimaryService: vi.fn(async (uuid) => { if (!services.has(uuid)) throw new DOMException('no service', 'NotFoundError'); return services.get(uuid); }),
  };
  const device = { name, gatt };
  const bluetooth = {
    requestDevice: vi.fn(async () => device),
    getDevices: vi.fn(async () => [device]),
  };
  return { bluetooth, device, gatt, characteristic, writes };
}

const bytesOf = (n) => Uint8Array.from({ length: n }, (_, i) => i % 256);

beforeEach(() => { resetBle(); localStorage.clear(); });
afterEach(() => { resetBle(); delete window.navigator.bluetooth; vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

describe('PRN2 Bluetooth (BLE) route', () => {
  it('is available only when the browser has Web Bluetooth', () => {
    setBluetooth(undefined);
    expect(isBleAvailable()).toBe(false);
    expect(bleRoute.available()).toBe(false);
    setBluetooth(fakePrinter().bluetooth);
    expect(bleRoute.available()).toBe(true);
  });

  it('Choose printer opens the Bluetooth list with all printer services and saves the name', async () => {
    const p = fakePrinter({ name: 'SHREYANS-588' });
    setBluetooth(p.bluetooth);
    const name = await chooseBlePrinter();
    expect(name).toBe('SHREYANS-588');
    expect(getPrinter().deviceName).toBe('SHREYANS-588');
    const opts = p.bluetooth.requestDevice.mock.calls[0][0];
    expect(opts.acceptAllDevices).toBe(true);
    expect(opts.optionalServices).toEqual(BLE_SERVICES.map((s) => s.service));
  });

  it('writes every byte in order in 180-byte chunks, the last one shorter', async () => {
    const p = fakePrinter();
    setBluetooth(p.bluetooth);
    await chooseBlePrinter();
    const data = bytesOf(400);
    await sendBle(data, { setting: getPrinter() });
    expect(p.writes.map((w) => w.length)).toEqual([180, 180, 40]);
    expect(p.writes.flat()).toEqual(Array.from(data));
    expect(p.characteristic.writeValueWithoutResponse).toHaveBeenCalledTimes(3);
  });

  it('uses the chunk size chosen in the settings', async () => {
    const p = fakePrinter();
    setBluetooth(p.bluetooth);
    await chooseBlePrinter();
    setPrinter({ chunkSize: 20 });
    await sendBle(bytesOf(50), { setting: getPrinter() });
    expect(p.writes.map((w) => w.length)).toEqual([20, 20, 10]);
  });

  it('uses writeValue when the printer has no write-without-response', async () => {
    const p = fakePrinter({ withoutResponse: false });
    setBluetooth(p.bluetooth);
    await chooseBlePrinter();
    await sendBle(bytesOf(10), { setting: getPrinter() });
    expect(p.characteristic.writeValue).toHaveBeenCalledTimes(1);
    expect(p.characteristic.writeValueWithoutResponse).not.toHaveBeenCalled();
  });

  it('finds the printer service that the printer really has (later service in the list)', async () => {
    const p = fakePrinter({ serviceUuid: BLE_SERVICES[2].service });
    setBluetooth(p.bluetooth);
    await chooseBlePrinter();
    await sendBle(bytesOf(5), { setting: getPrinter() });
    expect(p.writes.flat()).toEqual([0, 1, 2, 3, 4]);
  });

  it('reconnects once after a disconnect and finishes from the failed chunk', async () => {
    const p = fakePrinter({ failAtWrite: 4, chunk: 100 });
    setBluetooth(p.bluetooth);
    await chooseBlePrinter();
    setPrinter({ chunkSize: 100 });
    const data = bytesOf(450);
    await sendBle(data, { setting: getPrinter() });
    expect(p.writes.flat()).toEqual(Array.from(data));
    expect(p.writes).toHaveLength(5);
  });

  it('a second failure stops with an error (the caller shows Use print window)', async () => {
    const p = fakePrinter({ failAtWrite: 2, failTimes: 2 });
    setBluetooth(p.bluetooth);
    await chooseBlePrinter();
    await expect(sendBle(bytesOf(400), { setting: getPrinter() })).rejects.toThrow();
  });

  it('with no chosen printer it fails with code notFound', async () => {
    const p = fakePrinter();
    p.bluetooth.getDevices = vi.fn(async () => []);
    setBluetooth(p.bluetooth);
    await expect(sendBle(bytesOf(10), { setting: getPrinter() })).rejects.toMatchObject({ code: 'notFound' });
  });

  it('after a page reload it finds the saved printer by name without the picker', async () => {
    const p = fakePrinter({ name: 'BT-58' });
    setBluetooth(p.bluetooth);
    setPrinter({ route: 'ble', deviceName: 'BT-58' });
    await sendBle(bytesOf(10), { setting: getPrinter() });
    expect(p.bluetooth.requestDevice).not.toHaveBeenCalled();
    expect(p.writes.flat()).toHaveLength(10);
  });

  it('disconnects 60 s after the last print to save the printer battery', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const p = fakePrinter();
    setBluetooth(p.bluetooth);
    await chooseBlePrinter();
    await sendBle(bytesOf(10), { setting: getPrinter() });
    expect(p.gatt.connected).toBe(true);
    vi.advanceTimersByTime(IDLE_MS - 1);
    expect(p.gatt.disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(p.gatt.disconnect).toHaveBeenCalledTimes(1);
  });
});
