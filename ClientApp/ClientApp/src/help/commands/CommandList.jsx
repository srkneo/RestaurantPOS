import React, { useEffect, useRef } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { hintOf, nameOf } from './commandRead';

// HELP5: the commands above the box. The cursor stays in the box; a tap or a click picks one too.
export default function CommandList({ list, active, onMark, onPick }) {
  const { lang, t } = useI18n();
  const on = useRef(null);
  useEffect(() => { on.current?.scrollIntoView?.({ block: 'nearest' }); }, [active]);
  return (
    <div>
      <p className="help-label mb-1">{t('helpCommand.title')}</p>
      <ul id="help-commands" className="help-list help-commands" role="listbox" aria-label={t('helpCommand.title')}>
        {list.map((command, n) => (
          <li key={command.id} id={`help-c-${n}`} ref={n === active ? on : undefined} role="option" aria-selected={n === active} className={n === active ? 'active' : undefined}
            onMouseDown={(e) => e.preventDefault()} onMouseMove={() => onMark(n)} onClick={() => onPick(command)}>
            <span>{nameOf(command, lang)}</span>
            {hintOf(command, lang) && <small>{hintOf(command, lang)}</small>}
          </li>
        ))}
      </ul>
      <p className="visually-hidden" role="status">{t('helpCommand.count', { count: list.length })}</p>
    </div>
  );
}
