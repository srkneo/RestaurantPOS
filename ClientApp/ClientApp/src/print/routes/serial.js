import { getPrinter, setPrinter } from '../printerSetting';

// PRN3: print straight from Chrome/Edge on a laptop or desktop to a printer on USB, or a Bluetooth Classic
// printer paired in the computer's Bluetooth settings (Web Serial). WebUSB is the fallback for USB printer-class devices.
// Phones never list it: Android Chrome has no Web Serial, and its WebUSB is hidden on purpose.
export const BAUD_RATES = [9600, 19200, 38400, 115200];
export const DEFAULT_BAUD = 9600;
export const SERIAL_CHUNK = 4096;
export const USB_CHUNK = 16384;
export const IDLE_MS = 60_000;
const PRINTER_CLASS = 7;

let port = null;
let usbDevice = null;
let usbClaimed = null;
let idleTimer = null;

// Tests only: forget the chosen printer kept for this browser session.
export function resetSerial() {
  port = null;
  usbDevice = null;
  usbClaimed = null;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
}

function isMobile() {
  if (typeof navigator === 'undefined') return false;
  if (navigator.userAgentData?.mobile === true) return true;
  return /Android|Mobi|iPhone|iPad/i.test(navigator.userAgent || '');
}

export function isSerialAvailable() {
  if (typeof navigator === 'undefined' || isMobile()) return false;
  return !!navigator.serial || !!navigator.usb;
}

export function baudOf(setting) {
  const n = Number(setting?.baud);
  return BAUD_RATES.includes(n) ? n : DEFAULT_BAUD;
}

const hex4 = (n) => Number(n ?? 0).toString(16).padStart(4, '0');

export function portLabel(info) {
  if (info && info.usbVendorId != null) return `USB printer ${hex4(info.usbVendorId)}:${hex4(info.usbProductId)}`;
  return 'Bluetooth printer';
}

export function usbLabel(dev) {
  return dev?.productName || `USB printer ${hex4(dev?.vendorId)}:${hex4(dev?.productId)}`;
}

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

// Opens the browser's port or device list (must run from a tap). Saves a label on this device.
export async function chooseSerialPrinter() {
  if (navigator.serial) {
    const picked = await navigator.serial.requestPort();
    port = picked;
    usbDevice = null;
    const label = portLabel(typeof picked.getInfo === 'function' ? picked.getInfo() : {});
    setPrinter({ serialKind: 'serial', serialLabel: label });
    return label;
  }
  const dev = await navigator.usb.requestDevice({ filters: [{ classCode: PRINTER_CLASS }] });
  usbDevice = dev;
  usbClaimed = null;
  port = null;
  const label = usbLabel(dev);
  setPrinter({ serialKind: 'usb', serialLabel: label });
  return label;
}

async function findPort(setting) {
  if (port) return port;
  if (!navigator.serial || !setting?.serialLabel) return null;
  try {
    const ports = (await navigator.serial.getPorts()) || [];
    const label = (p) => portLabel(typeof p.getInfo === 'function' ? p.getInfo() : {});
    port = ports.find((p) => label(p) === setting.serialLabel) ?? null;
  } catch {
    port = null;
  }
  return port;
}

async function findUsb(setting) {
  if (usbDevice) return usbDevice;
  if (!navigator.usb || !setting?.serialLabel) return null;
  try {
    const list = (await navigator.usb.getDevices()) || [];
    usbDevice = list.find((d) => usbLabel(d) === setting.serialLabel) ?? null;
  } catch {
    usbDevice = null;
  }
  return usbDevice;
}

async function sendSerial(bytes, setting) {
  const p = await findPort(setting);
  if (!p) throw fail('serialNotFound', 'No printer chosen on this computer');
  if (!p.writable) await p.open({ baudRate: baudOf(setting) });
  const writer = p.writable.getWriter();
  try {
    for (let i = 0; i < bytes.length; i += SERIAL_CHUNK) {
      await writer.write(bytes.slice(i, i + SERIAL_CHUNK));
    }
  } finally {
    writer.releaseLock();
  }
}

export function printerInterface(dev) {
  const config = dev.configuration ?? dev.configurations?.[0];
  for (const intf of config?.interfaces ?? []) {
    const alternates = intf.alternates?.length ? intf.alternates : [intf.alternate].filter(Boolean);
    for (const alt of alternates) {
      if (alt.interfaceClass !== PRINTER_CLASS) continue;
      const out = (alt.endpoints ?? []).find((e) => e.direction === 'out' && e.type === 'bulk');
      if (out) return { interfaceNumber: intf.interfaceNumber, endpointNumber: out.endpointNumber };
    }
  }
  return null;
}

async function sendUsb(bytes, setting) {
  const dev = await findUsb(setting);
  if (!dev) throw fail('serialNotFound', 'No printer chosen on this computer');
  try {
    if (!dev.opened) await dev.open();
    if (!dev.configuration) await dev.selectConfiguration(1);
  } catch {
    throw fail('usbBusy', 'This USB printer is held by its Windows driver');
  }
  const found = printerInterface(dev);
  if (!found) throw fail('usbBusy', 'No printer interface on this USB device');
  if (usbClaimed !== found.interfaceNumber) {
    try {
      await dev.claimInterface(found.interfaceNumber);
      usbClaimed = found.interfaceNumber;
    } catch {
      throw fail('usbBusy', 'This USB printer is held by its Windows driver');
    }
  }
  for (let i = 0; i < bytes.length; i += USB_CHUNK) {
    await dev.transferOut(found.endpointNumber, bytes.slice(i, i + USB_CHUNK));
  }
}

function closeLater() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    idleTimer = null;
    try {
      if (port?.writable) await port.close();
    } catch {
      // already closed
    }
    try {
      if (usbDevice?.opened) await usbDevice.close();
      usbClaimed = null;
    } catch {
      // already closed
    }
  }, IDLE_MS);
}

export async function sendSerialRoute(bytes, ctx = {}) {
  const setting = ctx.setting ?? getPrinter();
  if (idleTimer) clearTimeout(idleTimer);
  const useUsb = setting.serialKind === 'usb' || (!navigator.serial && !!navigator.usb);
  try {
    if (useUsb) await sendUsb(bytes, setting);
    else await sendSerial(bytes, setting);
  } finally {
    // Keep the port open for quick next prints, then let it go.
    closeLater();
  }
}

export const serialRoute = {
  labelKey: 'printer.route.serial',
  label: 'USB or Bluetooth printer on this computer',
  wants: 'bytes',
  available: isSerialAvailable,
  send: sendSerialRoute,
};
