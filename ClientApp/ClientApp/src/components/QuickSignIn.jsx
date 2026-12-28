import React, { useState } from 'react';
import { useAuth } from '../AuthContext';
import { useT } from '../i18n/I18nContext';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const digits = (text) => text.replace(/\D/g, '').slice(0, 6);

// QUICK1 (owner, 27 Dec 2026): the people who chose a PIN on this device. Tap the name, type the PIN; with a finger or the keyboard.
export default function QuickSignIn({ people, onDone, onPassword }) {
  const t = useT();
  const { loginPin } = useAuth();
  const [person, setPerson] = useState(people.length === 1 ? people[0] : null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const choose = (next) => {
    setPerson(next);
    setPin('');
    setError('');
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy || pin.length < 4) return;
    setBusy(true);
    setError('');
    let answer = 'failed';
    try {
      answer = await loginPin(person.key, pin);
    } catch {
      // the server cannot be reached
    }
    setBusy(false);
    if (answer === true) onDone();
    else {
      setPin('');
      setError(t({ 'wrong-pin': 'quick.wrong', 'locked-out': 'quick.locked', 'password-needed': 'quick.passwordNeeded' }[answer] ?? 'common.error'));
    }
  };

  if (!person) {
    return (
      <div className="d-flex flex-column gap-2">
        <h1>{t('quick.who')}</h1>
        {people.map((p) => <button key={p.key} type="button" className="btn btn-outline-primary btn-lg" onClick={() => choose(p)}><span className="text-truncate">{p.name}</span></button>)}
        <button type="button" className="btn btn-link" onClick={onPassword}>{t('quick.usePassword')}</button>
      </div>
    );
  }
  return (
    <form className="d-flex flex-column gap-3" onSubmit={submit}>
      <h1 className="text-truncate">{person.name}</h1>
      <div>
        <label htmlFor="quick-pin" className="form-label">{t('quick.pin')}</label>
        <input id="quick-pin" type="password" inputMode="numeric" autoComplete="off" autoFocus className="form-control form-control-lg text-center" maxLength={6}
          value={pin} onChange={(e) => setPin(digits(e.target.value))} />
      </div>
      {error && <p className="text-danger mb-0" role="alert">{error}</p>}
      <div className="pos-pin-pad">
        {KEYS.map((k) => <button key={k} type="button" className="btn btn-outline-secondary btn-lg" onClick={() => setPin(digits(pin + k))}>{k}</button>)}
        <button type="button" className="btn btn-outline-secondary btn-lg" aria-label={t('quick.erase')} onClick={() => setPin(pin.slice(0, -1))}>⌫</button>
        <button type="button" className="btn btn-outline-secondary btn-lg" onClick={() => setPin(digits(pin + '0'))}>0</button>
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy || pin.length < 4}>{t('quick.ok')}</button>
      </div>
      {people.length > 1 && <button type="button" className="btn btn-link p-0" onClick={() => choose(null)}>{t('quick.other')}</button>}
      <button type="button" className="btn btn-link p-0" onClick={onPassword}>{t('quick.usePassword')}</button>
    </form>
  );
}
