import { useEffect } from 'react';

// KDS2: keep the screen on while the kitchen or token screen is open (Screen Wake Lock).
// The browser drops the lock when the tab is hidden, so it is asked again when the tab is visible again.
// Browsers without Wake Lock, or that refuse it (battery saver), simply let the screen sleep: no error.
export function useWakeLock(enabled = true) {
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !navigator.wakeLock) return undefined;
    let lock = null;
    let stopped = false;
    const request = async () => {
      try {
        const next = await navigator.wakeLock.request('screen');
        if (stopped) {
          Promise.resolve(next?.release?.()).catch(() => {});
          return;
        }
        lock = next;
      } catch {
        // not allowed here: the screen may sleep
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') request();
    };
    request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      try {
        Promise.resolve(lock?.release?.()).catch(() => {});
      } catch {
        // already released
      }
    };
  }, [enabled]);
}
