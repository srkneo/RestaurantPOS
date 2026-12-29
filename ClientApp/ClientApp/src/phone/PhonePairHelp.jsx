import React, { useEffect } from 'react';
import { usePhoneWords } from './words';

// OFFA8: no printer to choose from yet. The app asks for Bluetooth, shows the way to the phone's Bluetooth page, and looks again when the
// person comes back from there.
export default function PhonePairHelp({ onLook }) {
  const w = usePhoneWords();
  useEffect(() => {
    const look = () => { if (document.visibilityState !== 'hidden') onLook(); };
    window.addEventListener('phone-bluetooth', look);
    document.addEventListener('visibilitychange', look);
    window.AioPhone?.allowBluetooth?.();
    return () => { window.removeEventListener('phone-bluetooth', look); document.removeEventListener('visibilitychange', look); };
  }, [onLook]);
  return (
    <div className="d-flex flex-column gap-2 align-items-start">
      <p className="mb-0">{w('pairHint')}</p>
      <button type="button" className="btn btn-primary" onClick={() => window.AioPhone?.openBluetooth?.()}>{w('pairOpen')}</button>
    </div>
  );
}
