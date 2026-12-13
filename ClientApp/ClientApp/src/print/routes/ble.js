import { getPrinter, setPrinter } from '../printerSetting';

// PRN2: print straight from Chrome to a Bluetooth Low Energy (BLE) receipt printer with Web Bluetooth. No app.
// Not on iPhone/iPad: Safari has no Web Bluetooth, so the route is hidden there.
export const BLE_SERVICES = [
  { service: '000018f0-0000-1000-8000-00805f9b34fb', characteristic: '00002af1-0000-1000-8000-00805f9b34fb' },
  { service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', characteristic: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f' },
  { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', characteristic: '49535343-8841-43f4-a8d4-ecbe34729bb3' },
  { service: '0000ff00-0000-1000-8000-00805f9b34fb', characteristic: '0000ff02-0000-1000-8000-00805f9b34fb' },
];

// PRN7a (Mahesh, 13 Dec): 180-byte chunks sent back to back without a response made cheap printers (20-byte BLE packets)
// drop packets; a lost GS v 0 header then printed the picture bytes as metres of symbols. Bluetooth speed replaces the
// raw chunk size: Safe (20 bytes, default) / Normal (100) / Fast (180). Old saved chunk sizes are ignored (Safe).
export const BLE_SPEEDS = { safe: 20, normal: 100, fast: 180 };
export const DEFAULT_SPEED = 'safe';
export const DEFAULT_CHUNK = BLE_SPEEDS[DEFAULT_SPEED];
export const PAUSE_MS = 15;
export const MAX_JOB_BYTES = 64 * 1024;
export const IDLE_MS = 60_000;

let device = null;
let idleTimer = null;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Tests only: forget the chosen printer kept for this browser session.
export function resetBle() {
  device = null;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
}

export function isBleAvailable() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth;
}

export function speedOf(setting) {
  const speed = setting?.bleSpeed;
  return Object.hasOwn(BLE_SPEEDS, speed) ? speed : DEFAULT_SPEED;
}

export function chunkSizeOf(setting) {
  return BLE_SPEEDS[speedOf(setting)];
}

// PRN7a: where each raster picture band (GS v 0 header + its rows) starts and ends in a print job.
export function rasterBands(bytes) {
  const bands = [];
  let i = 0;
  while (i + 7 < bytes.length) {
    if (bytes[i] === 0x1d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30) {
      const end = Math.min(bytes.length, i + 8 + (bytes[i + 4] + bytes[i + 5] * 256) * (bytes[i + 6] + bytes[i + 7] * 256));
      bands.push({ start: i, end });
      i = end;
    } else {
      i += 1;
    }
  }
  return bands;
}

// PRN7a: after a reconnect go on from the start of the band the failed chunk was in, never from the middle of a band.
export function restartAt(bytes, offset, bands = rasterBands(bytes)) {
  const band = bands.find((b) => offset > b.start && offset < b.end);
  return band ? band.start : offset;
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

// PRN7a: with a response whenever the printer offers 'write' (the printer says when it is ready for more);
// without a response only when that is all it has, then a short pause after every chunk.
async function writeChunk(ch, chunk, pause) {
  const props = ch.properties ?? {};
  if (props.write && typeof ch.writeValueWithResponse === 'function') {
    await ch.writeValueWithResponse(chunk);
  } else if (props.writeWithoutResponse && typeof ch.writeValueWithoutResponse === 'function') {
    await ch.writeValueWithoutResponse(chunk);
    await pause(PAUSE_MS);
  } else {
    await ch.writeValue(chunk);
  }
}

export async function sendBle(bytes, ctx = {}) {
  if (bytes.length > MAX_JOB_BYTES) {
    const err = new Error(`Print job of ${bytes.length} bytes is over the Bluetooth limit of ${MAX_JOB_BYTES} bytes`);
    err.code = 'tooBig';
    throw err;
  }
  const setting = ctx.setting ?? getPrinter();
  const dev = await findDevice(setting);
  if (!dev) {
    const err = new Error('No Bluetooth printer chosen');
    err.code = 'notFound';
    throw err;
  }
  if (idleTimer) clearTimeout(idleTimer);
  const size = chunkSizeOf(setting);
  const pause = ctx.pause ?? wait;
  const bands = rasterBands(bytes);
  let ch = await openCharacteristic(dev);
  let reconnected = false;
  let i = 0;
  while (i < bytes.length) {
    const chunk = bytes.slice(i, i + size);
    try {
      await writeChunk(ch, chunk, pause);
      i += chunk.length;
    } catch (err) {
      if (reconnected) throw err;
      reconnected = true; // one reconnect, then go on from the start of the band that failed
      ch = await openCharacteristic(dev);
      i = restartAt(bytes, i, bands);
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
