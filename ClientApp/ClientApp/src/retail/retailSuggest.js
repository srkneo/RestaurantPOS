import { useEffect, useState } from 'react';
import { parseScan } from './retailBill';

// GROCUI5 (22 Dec 2026): the list that opens under the scan box while a name is typed.
export const SUGGEST_MIN = 2;
// A barcode scanner types a whole code and Enter in less time than this, so a scan never opens the list.
export const SUGGEST_WAIT = 150;

// Only text with a letter in it (any language) is a name; a number is a barcode or short code and waits for Enter.
export function wantsList(text) {
  const { code } = parseScan(text);
  return code.length >= SUGGEST_MIN && /\p{L}/u.test(code);
}

// The product whose code was typed comes first, then names that start with the text, then the others, as the server sorted them.
export function sortMatches(list, code) {
  const typed = code.toLowerCase();
  const rank = (p) => {
    if ([p.shortCode, ...(p.barcodes ?? [])].some((c) => String(c ?? '').toLowerCase() === typed)) return 0;
    return p.name.toLowerCase().startsWith(typed) || (p.localName ?? '').toLowerCase().startsWith(typed) ? 1 : 2;
  };
  return list.map((p, n) => [rank(p), n, p]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

// The next marked row for an arrow key; it goes round at both ends. Nothing marked is -1.
export function moveMark(active, count, step) {
  if (count === 0) return -1;
  if (active < 0) return step > 0 ? 0 : count - 1;
  return (active + step + count) % count;
}

// The text around the typed part, to show that part in bold: [before, match, after], or the whole text when it is not in there.
export function splitMatch(text, typed) {
  const at = typed ? text.toLowerCase().indexOf(typed.toLowerCase()) : -1;
  return at < 0 ? [text, '', ''] : [text.slice(0, at), text.slice(at, at + typed.length), text.slice(at + typed.length)];
}

// The products for the text in the box: { text, code, quantity, list, close } or null. An answer for older text is dropped.
export function useSuggest(text) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    if (!wantsList(text)) return undefined;
    const { quantity, code } = parseScan(text);
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/retail/products?q=${encodeURIComponent(code)}`);
        const list = res.ok ? await res.json() : null;
        // close: the server found no such name and sends names that look like it.
        if (live && Array.isArray(list)) setFound({ text, code, quantity, list: sortMatches(list, code), close: res.headers?.get?.('X-Search-Close') === '1' });
      } catch {
        // Without internet there is no list; Enter still says what is wrong.
      }
    }, SUGGEST_WAIT);
    return () => { live = false; clearTimeout(timer); };
  }, [text]);
  return found?.text === text && found.list.length > 0 ? found : null;
}
