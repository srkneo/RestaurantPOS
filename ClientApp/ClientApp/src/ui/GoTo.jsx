import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';
import DialogHeader from './DialogHeader';
import { findPages, navPages, navVersion, onNavChange } from './navRegistry';

// KEY3 (22 Dec 2026): Ctrl+K. Type a part of a page's name, arrows mark one, Enter opens it. Esc or a click outside closes it.
export default function GoTo({ onClose, onOpen, onSignOut }) {
  const t = useT();
  const navigate = useNavigate();
  const input = useRef(null);
  const [text, setText] = useState('');
  const [mark, setMark] = useState(0);
  useSyncExternalStore(onNavChange, navVersion);
  const pages = [...navPages(), { to: '/about', label: t('about.title'), group: '' }, { to: null, label: t('nav.signOut'), group: '' }];
  const list = findPages(pages, text);
  const active = Math.min(mark, list.length - 1);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { document.getElementById(`goto-${active}`)?.scrollIntoView?.({ block: 'nearest' }); }, [active]);

  const open = (page) => {
    if (!page) return;
    onOpen();
    if (page.to === null) onSignOut();
    else navigate(page.to);
  };
  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') setMark(list.length ? (active + 1) % list.length : 0);
    else if (e.key === 'ArrowUp') setMark(list.length ? (active - 1 + list.length) % list.length : 0);
    else if (e.key === 'Enter') open(list[active]);
    else if (e.key === 'Escape') onClose();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="pos-overlay" role="presentation" onClick={onClose}>
      <div className="pos-dialog pos-goto d-flex flex-column gap-2" role="dialog" aria-modal="true" aria-labelledby="goto-title" onClick={(e) => e.stopPropagation()}>
        <DialogHeader id="goto-title" title={t('pageKeys.gotoTitle')} onClose={onClose} />
        <input ref={input} className="form-control" role="combobox" aria-expanded="true" aria-controls="goto-list" aria-autocomplete="list" aria-label={t('pageKeys.gotoBox')}
          aria-activedescendant={active >= 0 ? `goto-${active}` : undefined} placeholder={t('pageKeys.gotoBox')} autoComplete="off" value={text}
          onChange={(e) => { setText(e.target.value); setMark(0); }} onKeyDown={onKeyDown} />
        {list.length === 0 && <p className="pos-hint mb-0" role="status">{t('pageKeys.gotoNone')}</p>}
        <ul id="goto-list" className="pos-goto-list" role="listbox" aria-label={t('pageKeys.gotoTitle')}>
          {list.map((p, n) => (
            <li key={p.to ?? 'out'} id={`goto-${n}`} role="option" aria-selected={n === active} className={n === active ? 'active' : undefined}
              onMouseMove={() => setMark(n)} onClick={() => open(p)}>
              <span>{p.label}</span>{p.group && <small>{p.group}</small>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
