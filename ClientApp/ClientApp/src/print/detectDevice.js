// PRN5a: which kind of device this is, and which print routes to offer first. A website cannot scan for printers on its
// own: the first time the user picks the printer once from the browser's (or our app's) list.
export function detectDevice(nav = typeof navigator !== 'undefined' ? navigator : undefined, win = typeof window !== 'undefined' ? window : undefined) {
  const ua = nav?.userAgent || '';
  const touch = (nav?.maxTouchPoints ?? 0) > 1;
  let kind = 'desktop';
  if (win && win.AioPrinter != null) kind = 'own-app';
  else if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touch)) kind = 'ios';
  else if (/Android/i.test(ua)) kind = 'android';
  return { kind, hasBluetooth: !!nav?.bluetooth, hasSerial: !!nav?.serial, hasUsb: !!nav?.usb };
}

const ORDER = {
  'own-app': ['app', 'shop-pc', 'browser'],
  android: ['ble', 'android-app', 'shop-pc', 'browser'],
  desktop: ['serial', 'ble', 'shop-pc', 'browser'],
  ios: ['shop-pc', 'browser'],
};

// Routes that work on this device, best first. The browser print window is always last and always there.
export function recommendedRoutes(device, availableNames) {
  const have = new Set(availableNames ?? []);
  return (ORDER[device?.kind] ?? ORDER.desktop).filter((name) => name === 'browser' || have.has(name));
}

export const DIRECT_ROUTES = ['app', 'ble', 'serial', 'android-app', 'shop-pc'];
export const NEEDS_CHOOSE = ['app', 'ble', 'serial'];
