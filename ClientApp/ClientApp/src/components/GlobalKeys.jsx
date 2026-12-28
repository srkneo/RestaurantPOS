import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { isGroceryOnly, useCapabilities } from '../CapabilityContext';
import GoTo from '../ui/GoTo';
import PageKeysHelp from '../ui/PageKeysHelp';
import { focusBack } from '../ui/focusBack';
import { pageKey, runPageKey } from '../ui/pageKeys';
import { watchWindows } from '../ui/windowFocus';
import { navKeyTarget } from './dialogKeys';

// KEY1b (Mahesh, 11 Dec): Alt+P POS, Alt+O Orders, Alt+K Kitchen screen, Alt+R Reports from any staff page, only the pages
// this person's role and the business's features allow. Nothing happens while a window (pop-up) is open.
// KEY3 (22 Dec 2026): Ctrl+K Go to, F1 or ? the list of keys, and the keys of every page (ui/pageKeys.js).
export default function GlobalKeys() {
  const auth = useAuth();
  const capabilities = useCapabilities();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [shown, setShown] = useState(null);
  const back = useRef(null);
  const handler = useRef(null);
  // A window gives the cursor back to where it was when it closes.
  const show = (what) => {
    back.current = focusBack();
    setShown(what);
  };
  const close = () => {
    setShown(null);
    back.current?.();
  };
  handler.current = (e) => {
    const roles = auth?.user?.roles ?? [];
    if (roles.length === 0 || shown) return;
    const windowOpen = document.querySelector('[aria-modal="true"]') !== null;
    // The POS and the kitchen screen have a list of keys and arrow keys of their own.
    const ownHelp = /^\/(pos|kitchen|tokens)(\/|$)/.test(pathname);
    const action = pageKey(e, { windowOpen, ownHelp, ownRows: pathname.startsWith('/retail/billing') });
    if (action) {
      if (action === 'goto' || action === 'help') show(action);
      else if (!runPageKey(action, document, e.target)) return;
      e.preventDefault();
      return;
    }
    if (windowOpen) return;
    const to = navKeyTarget(e, roles, capabilities.has, isGroceryOnly(capabilities));
    if (!to) return;
    e.preventDefault();
    if (to !== pathname) void navigate(to);
  };
  useEffect(() => {
    const onKey = (e) => handler.current?.(e);
    const onGoTo = () => { if (!document.querySelector('[aria-modal="true"]')) show('goto'); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pos-goto', onGoTo);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pos-goto', onGoTo);
    };
  }, []);

  // FOCUS1: every window that opens has the cursor in its first box.
  useEffect(() => watchWindows(document), []);

  // After a page is opened from the menu the cursor starts at the page itself, so Tab goes on from its first button.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    const timer = setTimeout(() => {
      const now = document.activeElement;
      const main = document.querySelector('main');
      if (!main || (now && now !== document.body && !now.closest('.pos-nav'))) return;
      if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
      main.focus({ preventScroll: true });
    }, 150);
    return () => clearTimeout(timer);
  }, [pathname]);

  if (shown === 'goto') return <GoTo onClose={close} onOpen={() => setShown(null)} onSignOut={() => auth.logout?.()} />;
  if (shown === 'help') return <PageKeysHelp counter={pathname.startsWith('/retail/billing')} onClose={close} />;
  return null;
}
