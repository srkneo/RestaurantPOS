import React, { useCallback, useEffect, useState } from 'react';
import { I18nProvider, LanguageSwitch, useT } from '../i18n/I18nContext';
import { outletTypeName } from '../admin/outletTypeName';
import { Field } from '../ui/forms';
import { STARTER_MENUS } from './starterMenus';
import { isPin, newSalt, proofOf } from './pin';
import { usePhoneWords } from './words';
import { hasFiles } from './files';
import { fingerReady } from './finger';
import HaveShop from './HaveShop';

// OFFA3: what the offline app shows before the POS: the set-up on the first day, then the PIN each time the app is opened. The POS behind it
// starts only when the phone is open, so it never sees a locked engine. "Sign out" in the menu locks the app again (install.js says it).
const digits = (value) => value.replace(/\D/g, '').slice(0, 6);
const post = (url, body, method = 'POST') => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function PinField({ id, label, hint, value, onChange, autoFocus = false }) {
  return (
    <Field id={id} label={label} hint={hint}>
      <input id={id} type="password" inputMode="numeric" autoComplete="off" className="form-control form-control-lg" required autoFocus={autoFocus} value={value} onChange={(e) => onChange(digits(e.target.value))} />
    </Field>
  );
}

const Problem = ({ children }) => (children ? <p className="text-danger mb-0" role="alert">{children}</p> : null);

function SetUp({ onDone, onHave }) {
  const t = useT();
  const w = usePhoneWords();
  const [form, setForm] = useState({ name: '', type: '', mobile: '', pin: '', again: '', sample: true });
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async (e) => {
    e.preventDefault();
    if (!/^[6-9]\d{9}$/.test(form.mobile)) { setProblem(w('mobileError')); return; }
    if (form.pin !== form.again) { setProblem(w('pinDiffers')); return; }
    setBusy(true);
    try {
      const salt = newSalt();
      const res = await post('/api/phone/setup', { name: form.name, type: form.type, mobile: form.mobile, sample: form.sample, salt, proof: await proofOf(form.pin, salt) });
      if (res.ok) onDone();
      else setProblem((await res.json()).message);
    } catch {
      setProblem(w('failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="pos-login-card" onSubmit={save}>
      <LanguageSwitch />
      <div><h1>{w('welcome')}</h1><p className="text-body-secondary mb-0">{w('welcomeHint')}</p></div>
      {hasFiles() && <button type="button" className="btn btn-outline-secondary" onClick={onHave}>{w('have')}<span className="d-block small text-body-secondary">{w('haveHint')}</span></button>}
      <Field id="phone-name" label={w('name')} hint={w('nameHint')}>
        <input id="phone-name" className="form-control form-control-lg" required maxLength={100} value={form.name} onChange={(e) => set('name')(e.target.value)} />
      </Field>
      <div role="group" aria-labelledby="phone-type">
        <div id="phone-type" className="form-label">{w('type')}</div>
        <div className="row g-2">
          {[...Object.keys(STARTER_MENUS), 'grocery'].map((type) => (
            <div className="col-6" key={type}>
              <button type="button" aria-pressed={form.type === type} onClick={() => set('type')(type)} className={`btn w-100 h-100 px-2 text-wrap lh-sm ${form.type === type ? 'btn-primary' : 'btn-outline-secondary'}`}>{outletTypeName(t, type, type)}</button>
            </div>
          ))}
        </div>
      </div>
      <Field id="phone-mobile" label={w('mobile')}>
        <input id="phone-mobile" type="tel" inputMode="numeric" autoComplete="tel-national" className="form-control form-control-lg" required value={form.mobile} onChange={(e) => set('mobile')(e.target.value.replace(/\D/g, '').slice(0, 10))} />
      </Field>
      <PinField id="phone-pin" label={w('pin')} hint={w('pinHint')} value={form.pin} onChange={set('pin')} />
      <PinField id="phone-pin-again" label={w('pinAgain')} value={form.again} onChange={set('again')} />
      {form.type !== 'grocery' && <label className="form-check mb-0"><input type="checkbox" className="form-check-input" checked={form.sample} onChange={(e) => set('sample')(e.target.checked)} /> <span className="form-check-label">{w('sample')}</span></label>}
      <Problem>{problem}</Problem>
      <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !form.name.trim() || !form.type || !isPin(form.pin)}>{w('start')}</button>
    </form>
  );
}

function NewPin({ salt: kept, onDone, onBack }) {
  const w = usePhoneWords();
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState('');
  const save = async (e) => {
    e.preventDefault();
    if (pin !== again) { setProblem(w('pinDiffers')); return; }
    const salt = kept ?? newSalt(); // the same one: the PINs of the staff hang on it
    const res = await post('/api/phone/pin', { salt, proof: await proofOf(pin, salt) }, 'PUT');
    if (res.ok) onDone();
    else setProblem((await res.json().catch(() => null))?.message ?? w('failed'));
  };
  return (
    <form className="pos-login-card" onSubmit={save}>
      <h1>{w('newPin')}</h1>
      <PinField id="phone-pin" label={w('pin')} hint={w('pinHint')} value={pin} onChange={setPin} autoFocus />
      <PinField id="phone-pin-again" label={w('pinAgain')} value={again} onChange={setAgain} />
      <Problem>{problem}</Problem>
      <button type="submit" className="btn btn-primary btn-lg" disabled={!isPin(pin)}>{w('save')}</button>
      <button type="button" className="btn btn-link p-0" onClick={onBack}>{w('back')}</button>
    </form>
  );
}

// FINGER1: asked by itself when the app starts, not right after somebody signed out. The button asks again.
function useFinger({ on, atOnce, onDone, setProblem }) {
  const w = usePhoneWords();
  const [ready] = useState(() => on && fingerReady());
  const ask = useCallback(() => { setProblem(''); window.AioPhone.askFinger(w('finger'), w('fingerPin')); }, [w, setProblem]);
  const [first] = useState(() => ready && atOnce);
  useEffect(() => { if (first) ask(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const heard = async ({ detail }) => {
      if (detail === 'ok' && (await post('/api/phone/finger', {})).ok) onDone();
      else if (detail !== 'cancel') setProblem(w(detail === 'many' ? 'fingerMany' : 'fingerFailed'));
    };
    window.addEventListener('phone-finger', heard);
    return () => window.removeEventListener('phone-finger', heard);
  }, [onDone, setProblem, w]);
  return ready ? ask : null;
}

function Locked({ state, atOnce, onDone, onForgot }) {
  const w = usePhoneWords();
  const [pin, setPin] = useState('');
  const [problem, setProblem] = useState('');
  const [wait, setWait] = useState(state.waitSeconds);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const askFinger = useFinger({ on: state.finger, atOnce, onDone, setProblem });

  const open = async (e) => {
    e.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      const res = await post('/api/phone/unlock', { proof: await proofOf(pin, state.salt) });
      if (res.ok) { onDone(); return; }
      setPin('');
      setWait((await res.json()).waitSeconds ?? 0);
      setProblem(w('wrongPin'));
    } catch {
      setProblem(w('failed'));
    } finally {
      setBusy(false);
    }
  };

  const forgot = () => { if (window.AioPhone?.confirmOwner() === 'nolock') setProblem(w('noLock')); };
  useEffect(() => {
    window.addEventListener('phone-owner-confirmed', onForgot);
    return () => window.removeEventListener('phone-owner-confirmed', onForgot);
  }, [onForgot]);

  return (
    <form className="pos-login-card" onSubmit={open}>
      <LanguageSwitch />
      <h1>{state.shop}</h1>
      <PinField id="phone-pin" label={w('enterPin')} value={pin} onChange={setPin} autoFocus />
      <Problem>{wait > 0 ? w('wait', { seconds: wait }) : problem}</Problem>
      <button type="submit" className="btn btn-primary btn-lg" disabled={busy || wait > 0 || !isPin(pin)}>{w('open')}</button>
      {askFinger && <button type="button" className="btn btn-outline-primary btn-lg" onClick={askFinger}>{w('finger')}</button>}
      {window.AioPhone && <div><button type="button" className="btn btn-link p-0" onClick={forgot}>{w('forgot')}</button><p className="small text-body-secondary mb-0">{w('forgotHint')}</p></div>}
    </form>
  );
}

function Gate({ children }) {
  const [state, setState] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [having, setHaving] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const look = useCallback(() => fetch('/api/phone').then((res) => res.json()).then((now) => { setState(now); setChoosing(false); }), []);
  useEffect(() => {
    look();
    const locked = () => { setSignedOut(true); look(); };
    window.addEventListener('phone-locked', locked);
    return () => window.removeEventListener('phone-locked', locked);
  }, [look]);

  // The POS starts on its first page: after "Sign out" the address is still the sign-in page of the online version.
  const opened = () => { window.history.replaceState(null, '', '/'); look(); };

  if (!state) return null;
  if (state.setUp && !state.locked) return children;
  let page = <Locked state={state} atOnce={!signedOut} onDone={opened} onForgot={() => setChoosing(true)} />;
  if (!state.setUp) page = having ? <HaveShop onBack={() => setHaving(false)} /> : <SetUp onDone={opened} onHave={() => setHaving(true)} />;
  else if (choosing) page = <NewPin salt={state.salt} onDone={opened} onBack={() => setChoosing(false)} />;
  return <main className="pos-login">{page}</main>;
}

export default function PhoneGate({ children }) {
  return <I18nProvider><Gate>{children}</Gate></I18nProvider>;
}
