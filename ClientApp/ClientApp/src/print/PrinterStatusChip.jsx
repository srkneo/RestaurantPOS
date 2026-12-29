import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';
import { DIRECT_ROUTES } from './detectDevice';
import { getPrinter, getPrinterStatus, PRINTER_STATUS_EVENT } from './printerSetting';
import { listPaired } from './routes/app';
import { usePhoneWords } from '../phone/words';
import './printerChip.css';

// PRN5b2: on the POS, when this device prints straight to a printer, a chip shows the printer's name and a dot:
// green after the last print worked, red (with "Print failed") after it failed, grey before the first print.
// Tap opens the Printer card. With the browser print window there is no chip.
const ROUTE_KEYS = { app: 'app', 'windows-app': 'windowsApp', ble: 'ble', serial: 'serial', 'android-app': 'androidApp', 'shop-pc': 'shopPc' };
const STATUS_KEYS = { ok: 'printer.statusOk', failed: 'printer.statusFailed', none: 'printer.statusNone' };

function printerChipName(setting, t) {
  if (setting.route === 'app') {
    const found = listPaired().find((d) => d.address === setting.appPrinter);
    if (found) return found.name;
  }
  if (setting.route === 'windows-app' && setting.windowsPrinter) return setting.windowsPrinter;
  if (setting.route === 'ble' && setting.deviceName) return setting.deviceName;
  if (setting.route === 'serial' && setting.serialLabel) return setting.serialLabel;
  const key = `printer.route.${ROUTE_KEYS[setting.route] ?? setting.route}`;
  const label = t(key);
  return label === key ? setting.route : label;
}

function printerChipState(status) {
  if (status === true) return 'ok';
  if (status === false) return 'failed';
  return 'none';
}

export default function PrinterStatusChip() {
  const t = useT();
  const navigate = useNavigate();
  const words = usePhoneWords();
  const [, setSeen] = useState(0);

  useEffect(() => {
    const refresh = () => setSeen((n) => n + 1);
    window.addEventListener(PRINTER_STATUS_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(PRINTER_STATUS_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const setting = getPrinter();
  if (!DIRECT_ROUTES.includes(setting.route)) return null;
  // In the Android apps nothing was chosen yet: that is not a print that failed.
  const choose = setting.route === 'app' && !setting.appPrinter;
  const state = choose ? 'none' : printerChipState(getPrinterStatus());
  const name = choose ? words('noPrinter') : printerChipName(setting, t);
  const statusText = t(STATUS_KEYS[state]);

  return (
    <div className="pos-printer-status">
      <button type="button" className="pos-printer-chip" data-status={state} title={statusText}
        aria-label={`${name}: ${statusText}`} onClick={() => { void navigate('/printer'); }}>
        <span className="pos-printer-dot" aria-hidden="true" />
        <span className="pos-printer-name">{name}</span>
        {state === 'failed' && <span className="pos-printer-failed">{t('printer.statusFailedShort')}</span>}
      </button>
    </div>
  );
}
