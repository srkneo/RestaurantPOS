import React, { useEffect, useRef } from 'react';
import { useT } from '../i18n/I18nContext';
import DialogHeader from './DialogHeader';
import { COUNTER_LIST, PAGE_KEYS } from './pageKeys';

// KEY3 (22 Dec 2026): F1 or ? on every page: the keys of this page, then the keys of every page. The POS has its own list.
export default function PageKeysHelp({ counter, onClose }) {
  const t = useT();
  const box = useRef(null);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e) => {
      if (e.key !== 'Escape' && e.key !== 'F1') return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const table = (title, keys) => (
    <table className="table table-sm mb-0 pos-keys-table">
      <caption className="fw-semibold pt-0" style={{ captionSide: 'top' }}>{title}</caption>
      <tbody>{keys.map(([key, label]) => <tr key={label}><th scope="row"><kbd>{key}</kbd></th><td>{t(label)}</td></tr>)}</tbody>
    </table>
  );
  return (
    <div className="pos-overlay" role="presentation" onClick={onClose}>
      <div ref={box} tabIndex={-1} data-window-focus="window" className="pos-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="page-keys-title" onClick={(e) => e.stopPropagation()}>
        <DialogHeader id="page-keys-title" title={t('keys.title')} onClose={onClose} />
        {counter && table(t('retail.till.keys'), COUNTER_LIST)}
        {table(t('pageKeys.everywhere'), PAGE_KEYS)}
        <p className="small mb-0"><a href="/help#help-keys">{t('keys.fullList')}</a></p>
      </div>
    </div>
  );
}
