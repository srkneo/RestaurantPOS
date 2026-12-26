import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { useT } from '../i18n/I18nContext';
import Icon from '../ui/Icon';
import { focusBack } from '../ui/focusBack';
import HelpPanel from './HelpPanel';
import './HelpBox.css';

// HELP1a (24 Dec 2026): ready answers to questions about the software, on every page after sign-in. Alt+H or the Help button.
export const openHelp = () => window.dispatchEvent(new Event('pos-help'));

// The button stands in the bar on top of each page, so it never covers a button, the total or the pay bar.
export function HelpButton({ className = 'btn btn-outline-secondary btn-sm px-2' }) {
  const t = useT();
  return (
    <button type="button" className={`${className} help-open`} title={t('helpBox.button')} aria-label={t('helpBox.button')} onClick={openHelp}>
      <Icon name="headset" /><span className="help-open-text">{t('helpBox.title')}</span>
    </button>
  );
}

const isHelpKey = (e) => e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === 'KeyH' || (!e.code && String(e.key).toLowerCase() === 'h'));
// The screen that the customer looks at and printouts have no Help.
const noHelp = (path) => path.startsWith('/retail/display') || path.startsWith('/print/');

export default function HelpBox() {
  const auth = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const back = useRef(null);
  // After "Open the page" the same answer comes back when Help is opened again, so the steps can be read next to the page.
  const last = useRef(null);
  const show = useRef(null);
  show.current = () => {
    if (open || !auth?.user || noHelp(pathname)) return false;
    back.current = focusBack();
    setOpen(true);
    return true;
  };
  useEffect(() => {
    const onKey = (e) => { if (isHelpKey(e) && show.current()) e.preventDefault(); };
    const onOpen = () => { show.current(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pos-help', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pos-help', onOpen);
    };
  }, []);

  if (!open || !auth?.user) return null;
  const close = (answer) => {
    last.current = answer ? { answer, until: Date.now() + 10 * 60_000 } : null;
    setOpen(false);
    if (!answer) back.current?.();
  };
  return <HelpPanel start={last.current && last.current.until > Date.now() ? last.current.answer : null} onClose={close} />;
}
