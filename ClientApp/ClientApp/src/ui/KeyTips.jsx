import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SCROLL, findTips, pressTip, scrollTips } from './tipKeys';
import './keyTips.css';

const TAP = 700; // ms: a longer press of Alt is not a tap

// KEY5 (24 Dec 2026): a tap on Alt (or the Alt button on top) shows a key on every button, the next key presses it. Alt with another
// key still does what it did (Alt+N, Alt+P ...).
export default function KeyTips() {
  const [tips, setTips] = useState(null);
  const [typed, setTyped] = useState('');
  const now = useRef(null);
  now.current = { tips, typed };

  useEffect(() => {
    let altAt = null;
    const close = () => { setTips(null); setTyped(''); };
    const open = () => {
      const found = findTips(document);
      setTyped('');
      setTips(found.length > 0 ? found : null);
    };
    const take = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };

    const onKeyDown = (e) => {
      if (e.key === 'Alt' && e.code !== 'AltRight' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (!e.repeat) altAt = Date.now();
        // Otherwise Windows gives the keyboard to the browser's own menu.
        e.preventDefault();
        return;
      }
      altAt = null;
      const { tips: list, typed: before } = now.current;
      if (!list) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Shift') return;
      take(e);
      if (e.key === 'Backspace' && before) { setTyped(''); return; }
      if (SCROLL[e.key]) { scrollTips(e.key); open(); return; }
      // The place of the key, so that a Gujarati or Hindi keyboard works too.
      const key = /^(?:Key|Digit|Numpad)([A-Z0-9])$/.exec(e.code ?? '')?.[1] ?? String(e.key).toUpperCase();
      const text = before + key;
      const hit = list.find((tip) => tip.code === text);
      if (hit) {
        close();
        if (hit.el.isConnected) pressTip(hit.el);
      } else if (list.some((tip) => tip.code.startsWith(text))) setTyped(text);
      else close();
    };
    const onKeyUp = (e) => {
      if (e.key !== 'Alt') return;
      const tap = altAt !== null && Date.now() - altAt < TAP;
      altAt = null;
      if (!tap) return;
      e.preventDefault();
      if (now.current.tips) close();
      else open();
    };
    const away = () => { altAt = null; close(); };
    // The letters go with their buttons when the page moves.
    let waiting = false;
    const onScroll = () => {
      if (!now.current.tips || waiting) return;
      waiting = true;
      requestAnimationFrame(() => { waiting = false; if (now.current.tips) open(); });
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', away);
    window.addEventListener('resize', away);
    window.addEventListener('mousedown', away);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('pos-key-tips', open);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', away);
      window.removeEventListener('resize', away);
      window.removeEventListener('mousedown', away);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('pos-key-tips', open);
    };
  }, []);

  if (!tips) return null;
  return createPortal(
    <div data-key-tips data-testid="key-tips" aria-hidden="true">
      {tips.filter((tip) => tip.code.startsWith(typed)).map((tip) => (
        <kbd key={tip.code} className="key-tip" style={{ left: tip.x, top: tip.y }}>{tip.code}</kbd>
      ))}
    </div>,
    document.body,
  );
}
