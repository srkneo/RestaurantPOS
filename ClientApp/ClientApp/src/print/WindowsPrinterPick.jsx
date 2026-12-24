import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { refreshWindowsPrinters, windowsPrinters } from './routes/windowsApp';

// WIN1b: choose one of the printers installed in Windows (the set-up helper and the Printer card use the same fields).
// value and onChange: { windowsPrinter, windowsReceipt }.
export default function WindowsPrinterPick({ id, value, onChange }) {
  const t = useT();
  const [list, setList] = useState(windowsPrinters);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = value.windowsPrinter ?? '';

  const pick = (name) => onChange({ windowsPrinter: name, windowsReceipt: list.find((p) => p.name === name)?.receipt === true });
  const look = async () => {
    setBusy(true);
    setFailed(false);
    try {
      setList(await refreshWindowsPrinters());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="d-flex flex-column gap-2">
      {list.length === 0 && <p className="mb-0">{t('printer.windowsNone')}</p>}
      <div className="d-flex align-items-end gap-2 flex-wrap">
        {(list.length > 0 || chosen) && (
          <div className="flex-grow-1">
            <label htmlFor={`${id}-windows-printer`} className="form-label">{t('printer.windowsPick')}</label>
            <select id={`${id}-windows-printer`} className="form-select" value={chosen} onChange={(e) => pick(e.target.value)}>
              <option value="" disabled>-</option>
              {chosen && !list.some((p) => p.name === chosen) && <option value={chosen}>{chosen}</option>}
              {list.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
          </div>
        )}
        <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={look}>{t('printer.windowsRefresh')}</button>
      </div>
      {failed && <p className="text-danger mb-0" role="alert">{t('printer.failed')}</p>}
      {chosen && (
        <div className="form-check d-flex align-items-center gap-2" style={{ minHeight: 44 }}>
          <input id={`${id}-windows-receipt`} type="checkbox" className="form-check-input mt-0" checked={value.windowsReceipt !== false}
            onChange={(e) => onChange({ windowsPrinter: chosen, windowsReceipt: e.target.checked })} />
          <label htmlFor={`${id}-windows-receipt`} className="form-check-label">{t('printer.windowsReceipt')}</label>
        </div>
      )}
    </div>
  );
}
