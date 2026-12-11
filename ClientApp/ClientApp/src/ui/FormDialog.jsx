import React, { useEffect } from 'react';
import { useT } from '../i18n/I18nContext';
import DialogHeader from './DialogHeader';

// Dialog with a form: fields as children, Save and Cancel buttons. Escape cancels.
// size: 'normal' for forms, 'wide' for tables and row editors. hideCancel: one button only (read-only pop-ups).
// submitDisabled: the main button stays off until the form is complete (ADD1b: add-on group Min not met yet).
export default function FormDialog({ open, title, submitLabel, busy = false, error, onCancel, onSubmit, children, size = 'normal', hideCancel = false, submitDisabled = false }) {
  const t = useT();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="pos-overlay">
      <form className={`pos-dialog${size === 'wide' ? ' pos-dialog-wide' : ''} d-flex flex-column gap-3`} role="dialog" aria-modal="true" aria-labelledby="pos-form-title" noValidate
        onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }}>
        <DialogHeader id="pos-form-title" title={title} onClose={onCancel} />
        {children}
        {error && <p className="text-danger mb-0" role="alert">{error}</p>}
        <div className="pos-dialog-actions mt-0">
          {!hideCancel && <button type="button" className="btn btn-outline-secondary" onClick={onCancel}>{t('common.cancel')}</button>}
          <button type="submit" className="btn btn-primary" disabled={busy || submitDisabled}>{submitLabel ?? t('common.confirm')}</button>
        </div>
      </form>
    </div>
  );
}
