import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { useT } from '../i18n/I18nContext';
import './PairScreen.css';

// KDS1b: a TV or tablet shows a 6-digit code; the owner types it under Admin > Staff > Pair kitchen screen.
export const POLL_MS = 3000;

export function groupCode(code) {
  return code && code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code ?? '';
}

export function mmss(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const goHome = () => window.location.replace('/');

export default function PairScreen({ onPaired = goHome }) {
  const t = useT();
  const auth = useAuth();
  const [pair, setPair] = useState(null);
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const pairRef = useRef(null);
  const busyRef = useRef(false);

  const start = useCallback(async () => {
    try {
      const res = await fetch('/api/kitchen-pair/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!res.ok) throw new Error('start failed');
      const data = await res.json();
      // Server clock minus this screen's clock, so the countdown is right even when the TV's clock is wrong.
      const offset = Date.parse(data.now) - Date.now();
      const next = { code: data.code, pairId: data.pairId, expiresAt: Date.parse(data.expiresAt) - offset };
      pairRef.current = next;
      setPair(next);
      setOffline(false);
    } catch {
      pairRef.current = null;
      setOffline(true);
    }
  }, []);

  const poll = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const current = pairRef.current;
      if (!current || current.expiresAt <= Date.now()) {
        await start();
        return;
      }
      const res = await fetch(`/api/kitchen-pair/${encodeURIComponent(current.pairId)}`);
      if (res.status === 410 || res.status === 404) {
        await start();
        return;
      }
      if (!res.ok) throw new Error('poll failed');
      const data = await res.json();
      setOffline(false);
      if (data?.status === 'paired') onPaired();
    } catch {
      setOffline(true);
    } finally {
      busyRef.current = false;
    }
  }, [start, onPaired]);

  useEffect(() => {
    if (auth?.user) return undefined;
    start();
    const pollTimer = setInterval(poll, POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(pollTimer); clearInterval(clock); };
  }, [auth?.user, start, poll]);

  if (auth?.user) return <Navigate to="/" replace />;

  return (
    <main className="pos-pair-screen">
      <h1 className="pos-pair-title">{t('pair.title')}</h1>
      {pair ? (
        <>
          <p className="pos-pair-code" data-testid="pair-code" aria-label={t('pair.codeLabel')}>{groupCode(pair.code)}</p>
          <p className="pos-pair-help">{t('pair.howTo')}</p>
          <p className="pos-pair-timer">{t('pair.newCodeIn', { time: mmss(pair.expiresAt - now) })}</p>
        </>
      ) : (
        !offline && <p className="pos-pair-help">{t('pair.loading')}</p>
      )}
      {offline && <p className="pos-pair-offline" role="status">{t('pair.waitingInternet')}</p>}
    </main>
  );
}
