import { useCallback, useEffect, useState } from 'react';

// OFFA4: window.AioFiles (ShopFiles.kt) for the pages. A call starts something and comes back at once; what became of it comes as an event.
export const hasFiles = () => typeof window !== 'undefined' && Boolean(window.AioFiles);
const DAY = 86400000;

export function fileInfo() {
  try { return { place: null, lastAt: 0, lastError: null, ...JSON.parse(window.AioFiles.info()) }; } catch { return { place: null, lastAt: 0, lastError: null }; }
}

// { info, event, busy, start(name, ...args) }. busy ends with the next event, or when the person comes back from Android's window without choosing.
export function usePhoneFiles(onEvent) {
  const [info, setInfo] = useState(fileInfo);
  const [event, setEvent] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const heard = ({ detail }) => { setInfo(fileInfo()); setEvent(detail); setBusy(false); onEvent?.(detail); };
    window.addEventListener('phone-files', heard);
    return () => window.removeEventListener('phone-files', heard);
  }, [onEvent]);
  const start = useCallback((name, ...args) => {
    setEvent(null);
    setBusy(name === 'backupNow' || name === 'sendFile');
    window.AioFiles[name](...args);
  }, []);
  return { info, event, busy, start };
}

export const when = (lang, at) => new Date(at).toLocaleString({ gu: 'gu-IN', hi: 'hi-IN' }[lang] ?? 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// What the line on top says: null, or { word, days, canWait }. Without a backup place it starts after three days or twenty bills.
export function backupWarning(info, needs, now = Date.now()) {
  if (!needs || needs.moved || needs.bills === 0) return null;
  if (!info.place) {
    const age = needs.setUpAt ? now - Date.parse(needs.setUpAt) : 4 * DAY;
    return age > 3 * DAY || needs.bills >= 20 ? { word: 'warnNever', canWait: true } : null;
  }
  const days = Math.floor((now - info.lastAt) / DAY);
  return days >= 3 ? { word: 'warnOld', days, canWait: false } : null;
}
