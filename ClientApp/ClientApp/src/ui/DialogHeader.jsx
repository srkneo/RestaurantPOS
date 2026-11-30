import React from 'react';
import { useT } from '../i18n/I18nContext';

// FIX9: the title row of every pop-up (pos-dialog). The X in the top-right corner does exactly what Cancel / Close does,
// and the row stays at the top while a long pop-up scrolls (.pos-dialog-header in theme.css). Without onClose there is no X.
export default function DialogHeader({ id, title, onClose }) {
  const t = useT();
  return (
    <div className="pos-dialog-header">
      <h2 id={id}>{title}</h2>
      {onClose && (
        <button type="button" className="pos-dialog-close" aria-label={t('common.close')} onClick={onClose}>
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  );
}
