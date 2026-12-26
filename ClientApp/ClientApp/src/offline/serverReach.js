import { useSyncExternalStore } from 'react';

// SHOPOFF1 (owner, 25 Dec 2026): is the POS itself reachable? Windows and the browser say "offline" as soon as the internet is
// away, but the server of a shop PC is that PC, so billing goes on. And Wi-Fi without internet says "online". So the POS is asked.
let away = false;
let asking = null;
const listeners = new Set();
export const ASK_EVENT = 'pos-check-server';

const tell = (next) => {
  if (away === next) return;
  away = next;
  listeners.forEach((l) => l());
};

// True when the POS answers. A proxy that says its server is down (502 to 504) counts as away.
export function checkServer(fetchImpl = (...args) => fetch(...args)) {
  if (!asking) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 5000);
    asking = (async () => {
      try {
        const res = await fetchImpl('/health', { cache: 'no-store', signal: stop.signal });
        tell(res.status >= 502 && res.status <= 504);
      } catch {
        tell(true);
      } finally {
        clearTimeout(timer);
        asking = null;
      }
      return !away;
    })();
  }
  return asking;
}

// A page that got no answer asks for a check; only the bar under the menu does it, so a page alone sends nothing.
export const askForCheck = () => window.dispatchEvent(new Event(ASK_EVENT));

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useServerAway = () => useSyncExternalStore(subscribe, () => away);

// For tests.
export function resetReachForTests() {
  asking = null;
  tell(false);
}
