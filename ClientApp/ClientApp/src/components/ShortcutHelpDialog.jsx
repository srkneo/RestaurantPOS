import React from 'react';
import DialogHeader from '../ui/DialogHeader';
import { useT } from '../i18n/I18nContext';

// KEY1a: F1 (or ?) on the POS lists the keys of this screen; the tick box turns the key hints on the buttons on or off
// for this device. Esc, F1 or the X closes it.
export default function ShortcutHelpDialog({ open, keys, hints, onHints, onClose }) {
  const t = useT();
  if (!open) return null;
  return (
    <div className="pos-overlay" role="presentation" onClick={onClose}>
      <div data-window-focus="window" className="pos-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="pos-keys-title" onClick={(e) => e.stopPropagation()}>
        <DialogHeader id="pos-keys-title" title={t('keys.title')} onClose={onClose} />
        <div className="table-responsive">
          <table className="table table-sm mb-0 pos-keys-table">
            <thead>
              <tr><th scope="col">{t('keys.key')}</th><th scope="col">{t('keys.does')}</th></tr>
            </thead>
            <tbody>
              {keys.map(([key, label]) => (
                <tr key={label}><td><kbd>{key}</kbd></td><td>{t(label)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small text-body-secondary mb-0">{t('keys.laptop')}</p>
        <p className="small mb-0"><a href="/help#help-keys">{t('keys.fullList')}</a></p>
        <div className="form-check">
          <input id="pos-key-hints" type="checkbox" className="form-check-input" checked={hints} onChange={(e) => onHints(e.target.checked)} />
          <label htmlFor="pos-key-hints" className="form-check-label">{t('keys.showHints')}</label>
        </div>
      </div>
    </div>
  );
}
