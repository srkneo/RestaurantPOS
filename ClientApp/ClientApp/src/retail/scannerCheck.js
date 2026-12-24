import { SCAN_AVERAGE, SCAN_MIN } from './retailScanner';

// SCAN1 (24 Dec 2026): reads what a barcode scanner sends key by key and says in one word what is right or wrong with it.
export const HAND_AVERAGE = 120; // ms per key: slower than this is a person typing
export const QUIET = 500; // ms without a key: the scanner has finished, with or without Enter

// The last digit of an EAN-8, UPC-A or EAN-13 number follows from the others.
export function checkDigitFits(code) {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return true;
  const digits = [...code].map(Number);
  const last = digits.pop();
  const sum = digits.reverse().reduce((all, digit, at) => all + digit * (at % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === last;
}

// keys: [{ key, time }]; end: 'Enter', 'Tab' or null when nothing came after the code.
// Gives { kind, code, speed }, or null when there was no code at all.
export function judgeScan(keys, end) {
  const typed = keys.filter((k) => k.key.length === 1);
  if (typed.length === 0) return null;
  const code = typed.map((k) => k.key).join('');
  const speed = typed.length > 1 ? (typed[typed.length - 1].time - typed[0].time) / (typed.length - 1) : Infinity;
  const kind = () => {
    if (typed.length < 4 || speed > HAND_AVERAGE) return 'typed';
    if (/[^\x20-\x7e]/.test(code)) return 'language';
    if (/^\][A-Za-z]\d/.test(code)) return 'prefix';
    if (end === 'Tab') return 'tab';
    if (end !== 'Enter') return 'noEnter';
    if (!checkDigitFits(code)) return 'digit';
    return speed > SCAN_AVERAGE || code.length < SCAN_MIN ? 'boxOnly' : 'good';
  };
  return { kind: kind(), code, speed };
}
