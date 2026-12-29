import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import { qrSvg } from './qr.js';
import { when } from './files';
import { usePhoneWords } from './words';

// OFFA12: Admin, Kitchen screen. Turns on the small server in the app (KitchenBridge.kt) and shows the code for the kitchen phone.
function readState() {
  try { return JSON.parse(window.AioKitchen?.state() ?? '{}'); } catch { return {}; }
}

export default function PhoneKitchenPage({ again = () => window.location.reload() }) {
  const w = usePhoneWords();
  const { lang } = useI18n();
  const [state, setState] = useState(readState);
  const [asking, setAsking] = useState(false);
  const look = useCallback(() => setState(readState()), []);
  // The address changes when the hotspot goes on, and a phone can join at any moment.
  useEffect(() => {
    const id = setInterval(look, 2000);
    window.addEventListener('phone-kitchen-phones', look);
    return () => { clearInterval(id); window.removeEventListener('phone-kitchen-phones', look); };
  }, [look]);

  // The menu and the Orders page have other buttons with a kitchen, so the pages load again.
  const turn = async (on) => {
    const res = await fetch('/api/phone/kitchen', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) });
    if (!res.ok) return;
    window.AioKitchen.turn(on);
    again();
  };
  const remove = (id) => { window.AioKitchen.remove(id); look(); };
  const address = state.addresses?.[0] && state.port ? `${state.addresses[0]}:${state.port}` : null;
  const picture = useMemo(() => (address ? `data:image/svg+xml,${encodeURIComponent(qrSvg(`http://${address}/#${state.code}`))}` : null), [address, state.code]);

  return (
    <main className="container py-3 d-flex flex-column gap-3" style={{ maxWidth: 720 }}>
      <h1 className="h3 mb-0">{w('kitchen')}</h1>
      <p className="mb-0">{w('kitchenHint')}</p>
      {!state.on && (
        <>
          <p className="mb-0">{w('kitchenPaid')}</p>
          <button type="button" className="btn btn-lg btn-primary" onClick={() => turn(true)}>{w('kitchenTurnOn')}</button>
        </>
      )}
      {state.on && state.failed && <p className="alert alert-danger mb-0" role="alert">{w('kitchenFailed')}</p>}
      {state.on && !state.failed && (
        <>
          <section className="card"><div className="card-body d-flex flex-column gap-2">
            <h2 className="h5 mb-0">{w('kitchenStep1')}</h2>
            <p className="text-body-secondary mb-0">{w('kitchenStep1Hint')}</p>
            {!address && <p className="alert alert-warning mb-0" role="status">{w('kitchenNoNet')}</p>}
            <button type="button" className={`btn btn-lg ${address ? 'btn-outline-secondary' : 'btn-primary'}`} onClick={() => window.AioKitchen.openHotspot()}>{w('kitchenHotspot')}</button>
          </div></section>
          <section className="card"><div className="card-body d-flex flex-column gap-2">
            <h2 className="h5 mb-0">{w('kitchenStep2')}</h2>
            <p className="text-body-secondary mb-0">{w('kitchenStep2Hint')}</p>
          </div></section>
          {address && (
            <section className="card"><div className="card-body d-flex flex-column gap-2">
              <h2 className="h5 mb-0">{w('kitchenStep3')}</h2>
              <img src={picture} alt={`http://${address}`} className="align-self-center" style={{ width: 'min(100%, 260px)' }} />
              <p className="mb-0">{w('kitchenType', { address })}</p>
              <p className="display-6 text-center mb-0" data-testid="kitchen-code">{state.code}</p>
            </div></section>
          )}
          <section className="card"><div className="card-body d-flex flex-column gap-2">
            <h2 className="h5 mb-0">{w('kitchenPhones')}</h2>
            {state.phones.length === 0 && <p className="mb-0">{w('kitchenNone')}</p>}
            {state.phones.map((p) => (
              <div key={p.id} className="d-flex justify-content-between align-items-center gap-2">
                <span>{p.name}<span className="d-block small text-body-secondary">{when(lang, p.at)}</span></span>
                <button type="button" className="btn btn-outline-danger" aria-label={`${w('kitchenRemove')} ${p.name}`} onClick={() => remove(p.id)}>{w('kitchenRemove')}</button>
              </div>
            ))}
          </div></section>
          <p className="alert alert-info mb-0">{w('kitchenKeep')}</p>
          <button type="button" className="btn btn-lg btn-outline-danger" onClick={() => setAsking(true)}>{w('kitchenTurnOff')}</button>
        </>
      )}
      <ConfirmDialog open={asking} title={w('kitchenTurnOff')} message={w('kitchenOffAsk')} confirmLabel={w('kitchenTurnOff')} onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); turn(false); }} />
    </main>
  );
}
