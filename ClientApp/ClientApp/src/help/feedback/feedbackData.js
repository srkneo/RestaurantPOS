import { readErrors } from '../../ui/forms';

// HELP5: sends the words of the person, only after Yes. sent: false means that this shop PC has no internet: it keeps them and
// sends them by itself later. Nothing is sent a second time from here.
const PATIENCE = 12_000;

export async function sendFeedback({ kind, text, page }) {
  const stop = new AbortController();
  const wait = setTimeout(() => stop.abort(), PATIENCE);
  try {
    const res = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, text, page }), signal: stop.signal });
    if (res.ok) {
      const said = await res.json().catch(() => null);
      return { state: said?.sent === false ? 'kept' : 'sent', id: said?.id };
    }
    if (res.status === 403) return { state: 'notYours' };
    const errors = await readErrors(res).catch(() => ({}));
    return { state: 'failed', message: res.status === 400 ? Object.values(errors).find(Boolean) : undefined };
  } catch {
    // Too long without an answer: it may have arrived.
    return { state: stop.signal.aborted ? 'unsure' : 'failed' };
  } finally {
    clearTimeout(wait);
  }
}
