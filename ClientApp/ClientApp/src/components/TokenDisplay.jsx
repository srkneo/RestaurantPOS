import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as signalR from '@microsoft/signalr';
import { LanguageSwitch, useT } from '../i18n/I18nContext';
import { parseServerDate } from '../ui/format';
import { HelpButton } from '../help/HelpBox';
import { useWakeLock } from '../ui/useWakeLock';
import { useAuth } from '../AuthContext';
import { KITCHEN_ROLES, POS_ROLES } from '../modules/roles';
import './TokenDisplay.css';

const COOKING = ['Received', 'Preparing'];
const SHOWN = [...COOKING, 'Ready'];
const byToken = (a, b) => a.tokenNumber - b.tokenNumber;
// A ready token leaves the screen when staff press Served / Collected or the bill is paid,
// and at the latest 15 minutes after it became ready (the customer has surely taken it by then).
export const READY_SHOWN_MS = 15 * 60 * 1000;

const VOICE_LANGS = {
  en: { bcp47: 'en-IN', text: (n) => `Token ${n} ready` },
  hi: { bcp47: 'hi-IN', text: (n) => `टोकन ${n} तैयार है` },
  gu: { bcp47: 'gu-IN', text: (n) => `ટોકન ${n} તૈયાર છે` },
};

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function pickVoice(voices, langPrefix) {
  const exact = voices.find((v) => String(v.lang).toLowerCase() === langPrefix.toLowerCase());
  if (exact) return exact;
  const short = langPrefix.split('-')[0].toLowerCase();
  return voices.find((v) => String(v.lang).toLowerCase().startsWith(short)) ?? null;
}

function resolveSpeech(synth, voiceLang, tokenNumber) {
  if (!synth?.getVoices || !window.SpeechSynthesisUtterance) return null;
  const voices = synth.getVoices() ?? [];
  if (voices.length === 0) return null;
  const spec = VOICE_LANGS[voiceLang] ?? VOICE_LANGS.en;
  const direct = pickVoice(voices, spec.bcp47);
  if (direct) return { text: spec.text(tokenNumber), lang: spec.bcp47, voice: direct };
  if (voiceLang !== 'en') {
    const enVoice = pickVoice(voices, 'en-IN');
    if (enVoice) return { text: VOICE_LANGS.en.text(tokenNumber), lang: 'en-IN', voice: enVoice };
  }
  return null;
}

function speakOnce(synth, { text, lang, voice }) {
  return new Promise((resolve) => {
    try {
      const Utterance = window.SpeechSynthesisUtterance;
      const utter = new Utterance(text);
      utter.lang = lang;
      if (voice) utter.voice = voice;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      utter.onend = done;
      utter.onerror = done;
      setTimeout(done, 5000);
      synth.speak(utter);
    } catch {
      resolve();
    }
  });
}

async function playChime(ctxRef) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!ctxRef.current) ctxRef.current = new AudioCtx();
    const ctx = ctxRef.current;
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    const now = ctx.currentTime ?? 0;
    const tone = (freq, startOffset, duration) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.25, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };
    tone(880, 0, 0.14);
    tone(1175, 0.16, 0.18);
    await delay(360);
  } catch {
    // Web Audio blocked or unavailable
  }
}

// Customer-facing screen (a TV near the counter): tokens being prepared and tokens ready to collect, updated live.
export default function TokenDisplay() {
  const auth = useAuth();
  const t = useT();
  useWakeLock();
  const [orders, setOrders] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [readyMs, setReadyMs] = useState(READY_SHOWN_MS);
  const [soundMode, setSoundMode] = useState('voice');
  const [voiceLang, setVoiceLang] = useState('en');
  const [soundUnlocked, setSoundUnlocked] = useState(false);
  const [flashing, setFlashing] = useState({});

  const hydrationRef = useRef('pending'); // pending -> hydrating -> done
  const seenReadyRef = useRef(new Map());
  const queueRef = useRef([]);
  const playingRef = useRef(false);
  const audioCtxRef = useRef(null);
  const flashTimersRef = useRef(new Map());
  const soundConfigRef = useRef({ mode: 'voice', lang: 'en', unlocked: false });

  useEffect(() => {
    soundConfigRef.current = { mode: soundMode, lang: voiceLang, unlocked: soundUnlocked };
  }, [soundMode, voiceLang, soundUnlocked]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => () => {
    flashTimersRef.current.forEach((timerId) => clearTimeout(timerId));
    flashTimersRef.current.clear();
  }, []);

  const flashToken = useCallback((id) => {
    const prevTimer = flashTimersRef.current.get(id);
    if (prevTimer) clearTimeout(prevTimer);
    setFlashing((prev) => ({ ...prev, [id]: true }));
    const timerId = setTimeout(() => {
      flashTimersRef.current.delete(id);
      setFlashing((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }, 3000);
    flashTimersRef.current.set(id, timerId);
  }, []);

  const drainQueue = useCallback(async () => {
    if (playingRef.current) return;
    playingRef.current = true;
    try {
      while (queueRef.current.length > 0) {
        const next = queueRef.current.shift();
        const { mode, lang, unlocked } = soundConfigRef.current;
        if (mode === 'off' || !unlocked) continue;
        await playChime(audioCtxRef);
        if (mode === 'voice') {
          const synth = window.speechSynthesis;
          const speech = resolveSpeech(synth, lang, next.tokenNumber);
          if (speech) {
            await speakOnce(synth, speech);
            await delay(1000);
            await speakOnce(synth, speech);
          }
        }
      }
    } finally {
      playingRef.current = false;
    }
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/store/settings');
      if (!res.ok) return;
      const data = await res.json();
      if (data?.tokenSound) setSoundMode(data.tokenSound);
      if (data?.tokenVoiceLanguage) setVoiceLang(data.tokenVoiceLanguage);
      if (Number(data?.readyTokenMinutes) > 0) setReadyMs(Number(data.readyTokenMinutes) * 60000);
    } catch {
      // Keep default sound settings when unavailable.
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/orders');
      if (!res.ok) return;
      const data = await res.json();
      if (hydrationRef.current === 'pending') hydrationRef.current = 'hydrating';
      setOrders(data.filter((o) => SHOWN.includes(o.status)).map(({ id, tokenNumber, status, readyAt, calledAt }) => ({
        id, tokenNumber, status, readyAt, calledAt: calledAt ?? null,
      })));
      setLoaded(true);
    } catch {
      // Keeps the last board; reconnecting loads it again.
    }
  }, []);

  useEffect(() => {
    fetchSettings();
    fetchOrders();
    const upsert = (id, tokenNumber, status, calledAt) => setOrders((prev) => {
      const existing = prev.find((o) => o.id === id);
      const rest = prev.filter((o) => o.id !== id);
      const readyAt = status === 'Ready' ? (existing?.readyAt ?? new Date().toISOString()) : null;
      const nextCalledAt = calledAt !== undefined ? calledAt : (status === 'Ready' ? (existing?.calledAt ?? null) : null);
      return SHOWN.includes(status) ? [...rest, { id, tokenNumber, status, readyAt, calledAt: nextCalledAt }] : rest;
    });
    const connection = new signalR.HubConnectionBuilder().withUrl('/orderHub').withAutomaticReconnect().build();
    connection.on('ReceiveNewOrder', (o) => upsert(o.id, o.tokenNumber, o.status ?? 'Received', o.calledAt ?? null));
    connection.on('OrderUpdated', (o) => upsert(o.id, o.tokenNumber, o.status, o.calledAt ?? null));
    connection.on('OrderStatusChanged', (d) => upsert(d.orderId, d.tokenNumber, d.status));
    connection.on('TokenCalled', (d) => {
      setOrders((prev) => {
        const existing = prev.find((o) => o.id === d.orderId);
        if (existing) return prev.map((o) => (o.id === d.orderId ? { ...o, status: 'Ready', calledAt: d.calledAt } : o));
        return [...prev, { id: d.orderId, tokenNumber: d.tokenNumber, status: 'Ready', readyAt: d.calledAt, calledAt: d.calledAt }];
      });
    });
    connection.onreconnecting(() => setLive(false));
    connection.onreconnected(() => {
      setLive(true);
      fetchOrders();
    });
    connection.onclose(() => setLive(false));
    const started = connection.start().then(() => setLive(true)).catch(() => setLive(false));
    return () => {
      started.then(() => connection.stop());
    };
  }, [fetchSettings, fetchOrders]);

  useEffect(() => {
    const readyNow = orders.filter((o) => o.status === 'Ready');
    const readyIds = new Set(readyNow.map((o) => o.id));
    for (const id of [...seenReadyRef.current.keys()]) {
      if (!readyIds.has(id)) seenReadyRef.current.delete(id);
    }
    if (hydrationRef.current === 'pending') return;
    if (hydrationRef.current === 'hydrating') {
      readyNow.forEach((o) => seenReadyRef.current.set(o.id, o.calledAt ? String(o.calledAt) : 'ready:init'));
      hydrationRef.current = 'done';
      return;
    }
    for (const o of readyNow) {
      const key = o.calledAt ? String(o.calledAt) : 'ready:init';
      if (seenReadyRef.current.get(o.id) !== key) {
        seenReadyRef.current.set(o.id, key);
        flashToken(o.id);
        if (soundConfigRef.current.mode !== 'off' && soundConfigRef.current.unlocked) {
          queueRef.current.push({ id: o.id, tokenNumber: o.tokenNumber });
          drainQueue();
        }
      }
    }
  }, [orders, flashToken, drainQueue]);

  const enableSound = () => {
    setSoundUnlocked(true);
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
        if (audioCtxRef.current.state === 'suspended') audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // Ignore Web Audio resume errors in test environments
    }
  };

  const cooking = orders.filter((o) => COOKING.includes(o.status)).sort(byToken);
  const ready = orders
    .filter((o) => o.status === 'Ready' && !(o.readyAt && now - parseServerDate(o.readyAt).getTime() > readyMs))
    .sort(byToken);

  // TOKBACK1 (owner, 26 Dec 2026): the way back; in the Windows app there is no other one.
  const back = [[POS_ROLES, '/pos', 'tokens.backToPos'], [KITCHEN_ROLES, '/kitchen', 'tokens.backToKitchen']].find(([roles]) => roles.some((r) => auth?.user?.roles.includes(r)));

  return (
    <div className="tokens">
      <header className="tokens-head">
        <h1>{t('tokens.title')}</h1>
        {soundMode !== 'off' && !soundUnlocked && (
          <button type="button" className="tokens-sound-btn" onClick={enableSound}>{t('tokens.turnOnSound')}</button>
        )}
        <span className={`tokens-live${live ? '' : ' off'}`}>
          <span className="tokens-dot" aria-hidden="true" />
          {live ? t('tokens.live') : t('tokens.offline')}
        </span>
        <LanguageSwitch />
        <HelpButton className="" />
        {back && <Link to={back[1]} className="tokens-back">{t(back[2])}</Link>}
      </header>
      <div className="tokens-board">
        <section className="tokens-col" aria-labelledby="tokens-cooking">
          <h2 id="tokens-cooking">{t('tokens.preparing')}</h2>
          <ul>{cooking.map((o) => <li key={o.id}>{o.tokenNumber}</li>)}</ul>
        </section>
        <section className="tokens-col tokens-ready" aria-labelledby="tokens-ready">
          <h2 id="tokens-ready">{t('tokens.ready')}</h2>
          <ul>{ready.map((o) => <li key={o.id} className={flashing[o.id] ? 'tokens-flash' : undefined}>{o.tokenNumber}</li>)}</ul>
        </section>
      </div>
      {loaded && orders.length === 0 && <p className="tokens-empty">{t('tokens.empty')}</p>}
    </div>
  );
}
