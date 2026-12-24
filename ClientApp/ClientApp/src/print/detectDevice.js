import { windowsApp } from '../windows/windowsApp';

// PRN5a: which kind of device this is, and which print routes to offer first. A website cannot scan for printers on its
// own: the first time the user picks the printer once from the browser's (or our app's) list.
export function detectDevice(nav = typeof navigator !== 'undefined' ? navigator : undefined, win = typeof window !== 'undefined' ? window : undefined) {
  const ua = nav?.userAgent || '';
  const touch = (nav?.maxTouchPoints ?? 0) > 1;
  let kind = 'desktop';
  if (win && win.AioPrinter != null) kind = 'own-app';
  else if (windowsApp(win)) kind = 'windows-app';
  else if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touch)) kind = 'ios';
  else if (/Android/i.test(ua)) kind = 'android';
  return { kind, hasBluetooth: !!nav?.bluetooth, hasSerial: !!nav?.serial, hasUsb: !!nav?.usb };
}

const ORDER = {
  'own-app': ['app', 'shop-pc', 'browser'],
  'windows-app': ['windows-app', 'shop-pc', 'browser'],
  android: ['ble', 'android-app', 'shop-pc', 'browser'],
  desktop: ['serial', 'ble', 'shop-pc', 'browser'],
  ios: ['shop-pc', 'browser'],
};

// Routes that work on this device, best first. The browser print window is always last and always there.
export function recommendedRoutes(device, availableNames) {
  const have = new Set(availableNames ?? []);
  return (ORDER[device?.kind] ?? ORDER.desktop).filter((name) => name === 'browser' || have.has(name));
}

export const DIRECT_ROUTES = ['app', 'windows-app', 'ble', 'serial', 'android-app', 'shop-pc'];
export const NEEDS_CHOOSE = ['app', 'windows-app', 'ble', 'serial'];

// PRN6: the Set up printer helper first asks how the printer is connected. On a computer a USB printer installed in
// Windows comes first and prints through the browser print window (a website cannot see Windows printers); then the
// direct ways this device has, in the ORDER above (the print window is the USB choice there). Elsewhere the ORDER ways.
// 'Not sure' is always last and tries the ways in the ORDER above, one after the other.
export const USB_PC = 'usb-pc';
export const UNSURE = 'unsure';

export function connectionChoices(device, routes) {
  const list = routes ?? [];
  if (device?.kind === 'desktop') return [USB_PC, ...list.filter((name) => name !== 'browser'), UNSURE];
  return [...list, UNSURE];
}

// The highlighted choice keeps the ORDER above; a computer with no direct way highlights the USB choice.
export function defaultChoice(device, routes) {
  const first = routes?.[0] ?? 'browser';
  return device?.kind === 'desktop' && first === 'browser' ? USB_PC : first;
}

// The print route a choice uses; Not sure uses the way at tryIndex in the ORDER above.
export function routeForChoice(choice, routes, tryIndex = 0) {
  if (choice === USB_PC) return 'browser';
  if (choice === UNSURE) return routes?.[tryIndex] ?? 'browser';
  return choice;
}
