import React from 'react';
import { useT } from '../i18n/I18nContext';
import { listPaired } from './routes/app';
import { windowsPrinters } from './routes/windowsApp';
import { MAX_COPIES, billCopies, hasKotPrinter } from './kotPrinter';

// PRN8 (owner, 24 Dec 2026): on the Printer card: how many copies of a bill, and a printer of its own for the kitchen ticket.
export default function KotPrinterPick({ setting, onChange, showKot }) {
  const t = useT();
  const windows = setting.route === 'windows-app';
  const list = windows ? windowsPrinters().map((p) => ({ value: p.name, label: p.name, receipt: p.receipt })) : listPaired().map((d) => ({ value: d.address, label: d.name }));
  const chosen = (windows ? setting.kotWindowsPrinter : setting.kotAppPrinter) ?? '';
  const pick = (value) => onChange(windows
    ? { kotWindowsPrinter: value || null, kotWindowsReceipt: list.find((p) => p.value === value)?.receipt === true }
    : { kotAppPrinter: value || null });

  return (
    <>
      <div>
        <label htmlFor="printer-copies" className="form-label">{t('printer.copies')}</label>
        <select id="printer-copies" className="form-select" value={billCopies(setting)} onChange={(e) => onChange({ billCopies: Number(e.target.value) })}>
          {Array.from({ length: MAX_COPIES }, (_, n) => <option key={n + 1} value={n + 1}>{n + 1}</option>)}
        </select>
      </div>
      {showKot && hasKotPrinter(setting.route) && (
        <div className="d-flex flex-column gap-2">
          <div>
            <label htmlFor="printer-kot" className="form-label">{t('printer.kotPrinter')}</label>
            <select id="printer-kot" className="form-select" value={chosen} onChange={(e) => pick(e.target.value)}>
              <option value="">{t('printer.kotSame')}</option>
              {chosen && !list.some((p) => p.value === chosen) && <option value={chosen}>{chosen}</option>}
              {list.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>
          {chosen && (
            <div>
              <label htmlFor="printer-kot-width" className="form-label">{t('printer.kotWidth')}</label>
              <select id="printer-kot-width" className="form-select" value={setting.kotWidthMm ?? ''} onChange={(e) => onChange({ kotWidthMm: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">{t('printer.kotSameWidth')}</option>
                <option value="58">{t('printer.width.58')}</option>
                <option value="80">{t('printer.width.80')}</option>
              </select>
            </div>
          )}
          <p className="pos-hint mb-0">{t('printer.kotHint')}</p>
        </div>
      )}
    </>
  );
}
