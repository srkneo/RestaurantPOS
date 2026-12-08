import { getPrinter, setPrinter } from '../printerSetting';

// PRN2: print straight from Chrome to a Bluetooth Low Energy (BLE) receipt printer with Web Bluetooth. No app.
// Not on iPhone/iPad: Safari has no Web Bluetooth, so the route is hidden there.
export const BLE_SERVICES = [
  { service: '000018f0-0000-1000-8000-00805f9b34fb', characteristic: '00002af1-0000-1000-8000-00805f9b34fb' },
  { service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', characteristic: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f' },
  { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', characteristic: '49535343-8841-43f4-a8d4-ecbe34729bb3' },
  { service: '0000ff00-0000-1000-8000-00805f9b34fb', characteristic: '0000ff02-0000-1000-8000-00805f9b34fb' },
];
export const CHUNK_SIZES = [20, 100, 180, 512];
export const DEFAULT_CHUNK = 180;
export const IDLE_MS = 60_000;

let device = null;
let idleTimer = null;

// Tests only: forget the chosen printer kept for this browser session.
export function resetBle() {
  device = null;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
}

export function isBleAvailable() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth;
}

export function chunkSizeOf(setting) {
  const n = Number(setting?.chunkSize);
  return CHUNK_SIZES.includes(n) ? n : DEFAULT_CHUNK;
}

// Opens the browser's Bluetooth list (must run from a tap). Saves the name on this device.
export async function chooseBlePrinter() {
  const picked = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_SERVICES.map((s) => s.service),
  });
  device = picked;
  const name = picked?.name || 'Bluetooth printer';
  setPrinter({ deviceName: name });
  return name;
}

async function findDevice(setting) {
  if (device) return device;
  const name = setting?.deviceName;
  if (name && typeof navigator.bluetooth?.getDevices === 'function') {
    try {
      const list = await navigator.bluetooth.getDevices();
      const found = (list || []).find((d) => d.name === name);
      if (found) {
        device = found;
        return device;
      }
    } catch {
      // permission not kept by this browser: the user chooses the printer again
    }
  }
  return null;
}

const canWrite = (c) => !!(c?.properties?.writeWithoutResponse || c?.properties?.write);

async function openCharacteristic(dev) {
  const server = dev.gatt.connected ? dev.gatt : await dev.gatt.connect();
  for (const s of BLE_SERVICES) {
    let svc;
    try {
      svc = await server.getPrimaryService(s.service);
    } catch {
      continue;
    }
    let ch = null;
    try {
      ch = await svc.getCharacteristic(s.characteristic);
    } catch {
      ch = null;
    }
    if (!canWrite(ch) && typeof svc.getCharacteristics === 'function') {
      try {
        ch = (await svc.getCharacteristics()).find(canWrite) ?? null;
      } catch {
        ch = null;
      }
    }
    if (canWrite(ch)) return ch;
  }
  const err = new Error('No printer service on this Bluetooth device');
  err.code = 'noService';
  throw err;
}

async function writeChunk(ch, chunk) {
  if (ch.properties?.writeWithoutResponse && typeof ch.writeValueWithoutResponse === 'function') {
    await ch.writeValueWithoutResponse(chunk);
  } else {
    await ch.writeValue(chunk);
  }
}

export async function sendBle(bytes, ctx = {}) {
  const setting = ctx.setting ?? getPrinter();
  const dev = await findDevice(setting);
  if (!dev) {
    const err = new Error('No Bluetooth printer chosen');
    err.code = 'notFound';
    throw err;
  }
  if (idleTimer) clearTimeout(idleTimer);
  const size = chunkSizeOf(setting);
  let ch = await openCharacteristic(dev);
  let reconnected = false;
  let i = 0;
  while (i < bytes.length) {
    const chunk = bytes.slice(i, i + size);
    try {
      await writeChunk(ch, chunk);
      i += size;
    } catch (err) {
      if (reconnected) throw err;
      reconnected = true; // one reconnect, then continue from the chunk that failed
      ch = await openCharacteristic(dev);
    }
  }
  // Keep the connection for quick next prints, then let the printer sleep.
  idleTimer = setTimeout(() => {
    try {
      if (dev.gatt?.connected) dev.gatt.disconnect();
    } catch {
      // already gone
    }
  }, IDLE_MS);
}

export const bleRoute = {
  labelKey: 'printer.route.ble',
  label: 'Bluetooth printer (BLE)',
  wants: 'bytes',
  available: isBleAvailable,
  send: sendBle,
};
