import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { LanguageSwitch, useT } from '../i18n/I18nContext';
import WhereLabel from '../ui/WhereLabel';
import { windowsApp } from '../windows/windowsApp';
import QuickPinForm from './QuickPinForm';
import QuickSignIn from './QuickSignIn';

// QUICK1: a shop PC knows who has a PIN on this device. "Not now" is remembered here for each person.
const NO_PIN = 'pos-no-quick-pin:';
const askQuick = () => fetch('/api/auth/quick').then((res) => (res.ok ? res.json() : null)).catch(() => null);
const saidNo = (email) => {
  try { return localStorage.getItem(NO_PIN + email.trim().toLowerCase()) === '1'; } catch { return false; }
};

// LASTMAIL1 (owner, 28 Dec 2026): a shop PC and the Windows app keep the email of the last sign-in, so without a PIN only the
// password is typed. In a browser the browser does that itself.
const LAST_EMAIL = 'pos-last-email';
const lastEmail = () => { try { return localStorage.getItem(LAST_EMAIL) ?? ''; } catch { return ''; } };

const LOCK_PREFIX = 'pos-login-lock:';
const LOCK_LAST = 'pos-login-lock-last';

const lockKey = (email) => `${LOCK_PREFIX}${String(email ?? '').trim().toLowerCase()}`;

function readLock(email) {
  const key = lockKey(email);
  if (key === LOCK_PREFIX) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.unlockAtMs !== 'number' || parsed.unlockAtMs <= Date.now()) {
      sessionStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveLock(email, lock) {
  const normalized = String(email ?? '').trim().toLowerCase();
  if (!normalized) return;
  const key = `${LOCK_PREFIX}${normalized}`;
  try {
    if (lock) {
      sessionStorage.setItem(key, JSON.stringify(lock));
      sessionStorage.setItem(LOCK_LAST, normalized);
    } else {
      sessionStorage.removeItem(key);
      if (sessionStorage.getItem(LOCK_LAST) === normalized) sessionStorage.removeItem(LOCK_LAST);
    }
  } catch {
    // storage blocked: countdown stays active for the current tab
  }
}

function readInitialLock() {
  try {
    const last = sessionStorage.getItem(LOCK_LAST);
    if (!last) return { email: '', lock: null };
    const lock = readLock(last);
    if (!lock) {
      sessionStorage.removeItem(LOCK_LAST);
      return { email: '', lock: null };
    }
    return { email: lock.email || last, lock };
  } catch {
    return { email: '', lock: null };
  }
}

function formatCountdown(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Sign in. The platform owner gets a second step: the 6-digit code the server sends to Telegram.
const Login = () => {
  const { login, loginCode } = useAuth();
  const t = useT();
  const navigate = useNavigate();
  const [initial] = useState(() => readInitialLock());
  const [email, setEmail] = useState(() => initial.email || (windowsApp() ? lastEmail() : ''));
  const [emailKnown] = useState(() => email !== '');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [method, setMethod] = useState('telegram'); // telegram (platform owner) or app (authenticator app)
  const [error, setError] = useState(null);
  const [lock, setLock] = useState(initial.lock);
  const [lockExpired, setLockExpired] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [signupOpen, setSignupOpen] = useState(false);
  const [shopPc, setShopPc] = useState(false);
  const [people, setPeople] = useState([]);
  const [offer, setOffer] = useState(false);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);

  // Cloud only: offer the free trial to new restaurants (a shop PC says signup is closed).
  useEffect(() => {
    let alive = true;
    fetch('/api/signup/plans')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!alive) return null;
        setSignupOpen(data?.signupOpen === true);
        if (data?.signupOpen === false) {
          askQuick().then((quick) => {
            if (!alive || quick?.available !== true) return;
            setShopPc(true);
            setPeople(quick.people ?? []);
            const known = lastEmail();
            if (known && emailRef.current && !emailRef.current.value) {
              setEmail(known);
              passwordRef.current?.focus();
            }
          });
        }
        // WIN2a: a new Windows shop PC has no owner yet; its first page is the set-up page.
        return data?.signupOpen === false ? fetch('/api/setup') : null;
      })
      .then((res) => (res?.ok ? res.json() : null))
      .then((setup) => { if (alive && setup?.needed === true) navigate('/setup', { replace: true }); })
      .catch(() => {});
    return () => { alive = false; };
  }, [navigate]);

  useEffect(() => {
    if (!lock) return undefined;
    const tick = () => {
      const current = Date.now();
      setNowMs(current);
      if (current >= lock.unlockAtMs) {
        saveLock(lock.email, null);
        setLock(null);
        setLockExpired(true);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [lock]);

  const onEmailChange = (nextEmail) => {
    setEmail(nextEmail);
    setLockExpired(false);
    const existing = readLock(nextEmail);
    setLock(existing);
    if (existing) setNowMs(Date.now());
  };

  const remainingSeconds = lock ? Math.max(0, Math.ceil((lock.unlockAtMs - nowMs) / 1000)) : 0;
  const isLocked = !!lock && remainingSeconds > 0;

  const lockWhoText = () => {
    if (!lock) return '';
    if (lock.whoType === 'support') {
      return lock.phone ? t('login.lockedWho.supportPhone', { phone: lock.phone }) : t('login.lockedWho.support');
    }
    if (lock.whoType === 'owner') return t('login.lockedWho.owner');
    return lock.who || t('login.lockedWho.owner');
  };

  const alertMessage = (!challenge && isLocked)
    ? t('login.lockedCountdown', { time: formatCountdown(remainingSeconds), who: lockWhoText() })
    : error || (!challenge && lockExpired ? t('login.lockedReady') : null);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setLockExpired(false);
    setBusy(true);
    let result = false;
    try {
      result = challenge ? await loginCode(challenge, code.trim()) : await login(email, password);
    } finally {
      setBusy(false);
    }
    if (result === true) {
      saveLock(email, null);
      setLock(null);
      if (shopPc || windowsApp()) try { localStorage.setItem(LAST_EMAIL, email.trim()); } catch { /* typed again next time */ }
      if (shopPc && !challenge && !saidNo(email) && (await askQuick())?.offer === true) setOffer(true);
      else navigate('/', { replace: true });
    } else if (result?.twoStep) {
      saveLock(email, null);
      setLock(null);
      setChallenge(result.challenge);
      setMethod(result.method ?? 'telegram');
      setCode('');
    } else if (result?.sendFailed) {
      setError(t('login.sendFailed'));
    } else if (result?.status === 423 || result?.code === 'locked-out') {
      const untilMs = Date.parse(result.until);
      const serverNowMs = result.now ? Date.parse(result.now) : NaN;
      const remainingMs = Number.isFinite(untilMs) && Number.isFinite(serverNowMs)
        ? Math.max(1000, untilMs - serverNowMs)
        : Number.isFinite(untilMs)
          ? Math.max(1000, untilMs - Date.now())
          : 15 * 60 * 1000;
      const now = Date.now();
      const nextLock = {
        email: email.trim(),
        unlockAtMs: now + remainingMs,
        who: result.who || null,
        whoType: result.whoType || null,
        phone: result.phone || null,
      };
      saveLock(email, nextLock);
      setNowMs(now);
      setLock(nextLock);
    } else if (result?.status === 403) {
      if (!challenge) {
        saveLock(email, null);
        setLock(null);
      }
      if (result.code === 'account-disabled') setError(t('login.accountDisabled'));
      else if (result.code === 'business-disabled') setError(result.phone ? t('login.businessDisabledPhone', { phone: result.phone }) : t('login.businessDisabled'));
      else setError(result.message || t('login.error'));
    } else {
      if (!challenge) {
        saveLock(email, null);
        setLock(null);
      }
      setError(challenge ? t('login.codeError') : t('login.error'));
    }
  };

  const startAgain = () => {
    setChallenge(null);
    setCode('');
    setPassword('');
    setError(null);
  };

  const home = () => navigate('/', { replace: true });
  if (offer || (people.length > 0 && !challenge)) {
    return (
      <main className="pos-login">
        <div className="pos-login-card">
          <div className="d-flex justify-content-between align-items-center gap-2">
            <span className="pos-brand">{t('app.name')}</span>
            <LanguageSwitch />
          </div>
          {offer ? (
            <>
              <h1>{t('quick.title')}</h1>
              <p className="mb-0">{t('quick.explain')}</p>
              <QuickPinForm password={password} onSaved={home} onSkip={() => {
                try { localStorage.setItem(NO_PIN + email.trim().toLowerCase(), '1'); } catch { /* asked again next time */ }
                home();
              }} />
            </>
          ) : <><WhereLabel full /><QuickSignIn people={people} onDone={home} onPassword={() => setPeople([])} /></>}
        </div>
      </main>
    );
  }

  return (
    <main className="pos-login">
      <form className="pos-login-card" onSubmit={submit}>
        <div className="d-flex justify-content-between align-items-center gap-2">
          <span className="pos-brand">{t('app.name')}</span>
          <LanguageSwitch />
        </div>
        {!challenge && <WhereLabel full />}
        <h1>{challenge ? t('login.codeTitle') : t('login.title')}</h1>
        {!challenge && (
          <>
            <div>
              <label htmlFor="login-email" className="form-label">{t('login.email')}</label>
              <input ref={emailRef} id="login-email" type="email" className="form-control" autoComplete="username" autoFocus={!emailKnown} required
                value={email} onChange={(e) => onEmailChange(e.target.value)} />
            </div>
            <div>
              <label htmlFor="login-password" className="form-label">{t('login.password')}</label>
              <input ref={passwordRef} id="login-password" type="password" className="form-control" autoComplete="current-password" autoFocus={emailKnown} required
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          </>
        )}
        {challenge && (
          <div>
            <label htmlFor="login-code" className="form-label">{method === 'app' ? t('login.appCode') : t('login.code')}</label>
            <input id="login-code" className="form-control form-control-lg" inputMode={method === 'app' ? 'text' : 'numeric'} autoComplete="one-time-code"
              maxLength={method === 'app' ? 11 : 6} autoFocus required value={code}
              onChange={(e) => setCode(method === 'app' ? e.target.value.replace(/[^0-9A-Za-z-]/g, '') : e.target.value.replace(/\D/g, ''))} />
            <div className="form-text">{method === 'app' ? t('login.appCodeHint') : t('login.codeHint')}</div>
          </div>
        )}
        {alertMessage && (
          <p className={lockExpired && !error && !isLocked ? 'text-success mb-0' : 'text-danger mb-0'} role="alert">
            {alertMessage}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
          {busy ? t('login.submitting') : challenge ? t('login.verify') : t('login.submit')}
        </button>
        {challenge
          ? <button type="button" className="btn btn-link" onClick={startAgain}>{t('login.startAgain')}</button>
          : <Link to="/reset-password" className="text-center">{t('login.forgot')}</Link>}
        {!challenge && <Link to="/support-day-login" className="text-center small text-body-secondary">{t('login.supportDayCode')}</Link>}
        {!challenge && <Link to="/pair" className="text-center small text-body-secondary">{t('pair.useAsKitchen')}</Link>}
        {!challenge && signupOpen && <Link to="/signup" className="text-center">{t('signup.link')}</Link>}
        {!challenge && signupOpen && <Link to="/pricing" className="text-center">{t('pricing.link')}</Link>}
      </form>
    </main>
  );
};

export default Login;
