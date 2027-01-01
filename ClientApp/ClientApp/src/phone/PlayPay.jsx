import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '../ui/ToastContext';
import { dayText } from './licenceWords';

// OFFA9b (owner, 31 Dec 2026): the page Licence in an app from the Play Store. Google shows its own prices and takes the money (PlayBridge.kt);
// install.js passes the payment on to our server. Nothing here speaks of another way to pay.
export default function PlayPay({ play, w, lang }) {
  const { showToast } = useToast();
  const [offers, setOffers] = useState(null);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const bridge = window.AioPlay;
  const ask = useCallback(() => {
    setNote(null);
    setOffers(null);
    window.AioPlay?.ask(play.product);
  }, [play.product]);

  useEffect(() => {
    const heard = ({ detail }) => {
      if (detail.what === 'known') setOffers(detail.offers);
      else setBusy(false);
      if (detail.what === 'problem') { setNote({ bad: true, text: w('playNone') }); setOffers((now) => now ?? []); }
      if (detail.what === 'pending') setNote({ text: w('playPending') });
      if (detail.what === 'later') setNote({ bad: Boolean(detail.message), text: detail.message ?? w('playLater') });
      if (detail.what === 'paid') { setNote(null); showToast(w('payThanks', { date: dayText(lang, detail.until) })); }
    };
    window.addEventListener('phone-play', heard);
    ask();
    return () => window.removeEventListener('phone-play', heard);
  }, [ask, lang, showToast, w]);

  const buy = (plan) => {
    setBusy(true);
    setNote(null);
    bridge.buy(play.product, plan);
  };
  const runs = play.state && play.until && Date.parse(play.until) > Date.now();
  const failed = ['ON_HOLD', 'IN_GRACE_PERIOD', 'PAUSED'].includes(play.state);
  // Who pays by the month can go on to the year. What was stopped or could not be paid is put right in Google Play itself.
  const year = !failed && (!runs || (play.renews && play.plan === 'monthly'));
  const month = !failed && !runs;
  const button = (plan, words, main) => {
    const offer = offers?.find((o) => o.plan === plan);
    if (!offer) return null;
    return <button type="button" className={`btn btn-lg ${main ? 'btn-primary' : 'btn-outline-primary'}`} disabled={busy} onClick={() => buy(plan)}>{w(words, { price: offer.price })}</button>;
  };
  if (!bridge) return null;
  return (
    <>
      {runs && !failed && <p className="mb-0">{w(play.renews ? 'playRenews' : 'playEnds', { date: dayText(lang, play.until) })}</p>}
      {failed && <p className="alert alert-warning mb-0">{w('playFailed')}</p>}
      {offers === null && <p className="mb-0" role="status">{w('playLoading')}</p>}
      {offers?.length === 0 && !note && <p className="mb-0">{w('payHelp')}</p>}
      {year && button(play.yearly, 'playYear', true)}
      {month && button(play.monthly, 'playMonth', false)}
      {offers?.length > 0 && month && <p className="mb-0">{w('playHow')} {w('payEarly')}</p>}
      {note && <p className={`alert ${note.bad ? 'alert-danger' : 'alert-info'} mb-0`} role="alert">{note.text}</p>}
      {note?.bad && <button type="button" className="btn btn-outline-secondary btn-lg" onClick={ask}>{w('playAgain')}</button>}
      {(runs || failed) && <button type="button" className="btn btn-outline-secondary btn-lg" onClick={() => bridge.manage(play.product)}>{w('playManage')}</button>}
    </>
  );
}
