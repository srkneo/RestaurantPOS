import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useT } from '../i18n/I18nContext';
import DialogHeader from './DialogHeader';
import { focusBack } from './focusBack';
import { firstField } from './windowFocus';
import '../components/posKeys.css';

// Dialog with a form: fields as children, Save and Cancel buttons. Escape cancels.
// size: 'normal' for forms, 'wide' for tables and row editors. hideCancel: one button only (read-only pop-ups).
// submitDisabled: the main button stays off until the form is complete (ADD1b: add-on group Min not met yet).
// KEY1b (Mahesh, 11 Dec): the form takes the keyboard focus when it opens (unless a field already has it), Tab moves
// between its fields, and Enter outside a field presses the main button (inside a field the browser already does that;
// a button keeps its own Enter, a text area takes a new line). A switched-off main button ignores Enter too.
const FIRST_BOX = ['input:not([type="checkbox"]):not([type="radio"]):not([type="file"])', 'select', 'textarea'].map((s) => `${s}:not([disabled]):not([readonly])`).join(', ');

export default function FormDialog({ open, title, submitLabel, busy = false, error, onCancel, onSubmit, children, size = 'normal', hideCancel = false, submitDisabled = false }) {
  const t = useT();
  const formRef = useRef(null);

  // Before the window is painted: with a normal effect the first key could come before the cursor and get lost.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const form = formRef.current;
    if (!form) return undefined;
    // KEY3 (22 Dec 2026): the cursor starts in the first box, so typing can begin at once, and goes back to the button that
    // opened the window when it closes.
    const back = focusBack();
    if (!form.contains(document.activeElement)) (form.querySelector(FIRST_BOX) ?? firstField(form) ?? form).focus();
    return back;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        onCancel?.();
        return;
      }
      if (e.key !== 'Enter' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      const form = formRef.current;
      if (!form || (e.target !== form && form.contains(e.target))) return;
      e.preventDefault();
      if (busy || submitDisabled) return;
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else onSubmit?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel, onSubmit, busy, submitDisabled]);

  if (!open) return null;

  return (
    <div className="pos-overlay">
      <form ref={formRef} tabIndex={-1} data-window-focus="fields" className={`pos-dialog${size === 'wide' ? ' pos-dialog-wide' : ''} d-flex flex-column gap-3`} role="dialog" aria-modal="true" aria-labelledby="pos-form-title" noValidate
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
