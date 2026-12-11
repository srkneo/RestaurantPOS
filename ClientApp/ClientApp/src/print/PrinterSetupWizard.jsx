import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import DialogHeader from '../ui/DialogHeader';
import { availableRoutes, printDocument } from './directPrint';
import { getPrinter, setPrinter } from './printerSetting';
import { detectDevice, recommendedRoutes, NEEDS_CHOOSE } from './detectDevice';
import { chooseBlePrinter } from './routes/ble';
import { chooseSerialPrinter } from './routes/serial';
import { listPaired } from './routes/app';

// PRN5a: "Set up printer" in three steps: how is it connected (recommended first), choose the printer once, test print.
// Cancel puts this device's printer setting back as it was.
const KEY = 'pos.printer';

const tr = (t, key, fallback, vars) => {
  const v = t(key, vars);
  return v === key ? fallback : v;
};

export default function PrinterSetupWizard({ open, onClose }) {
  const t = useT();
  const { showToast } = useToast();
  const before = useRef(null);
  const device = useMemo(() => detectDevice(), [open]);
  const options = useMemo(() => {
    const names = availableRoutes(t).map((r) => r.name);
    return recommendedRoutes(device, names);
  }, [device, t, open]);
  const labels = useMemo(() => Object.fromEntries(availableRoutes(t).map((r) => [r.name, r.label])), [t, open]);
  const [step, setStep] = useState('how');
  const [index, setIndex] = useState(0);
  const [deviceName, setDeviceName] = useState('');
  const [appPrinter, setAppPrinter] = useState('');
  const [width, setWidth] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // PRN5b2: the auto-print boxes on the last step (saved at once; Cancel puts the whole setting back).
  const [autoBill, setAutoBill] = useState(false);
  const [autoKot, setAutoKot] = useState(false);

  useEffect(() => {
    if (!open) return;
    try { before.current = localStorage.getItem(KEY); } catch { before.current = null; }
    setStep('how');
    setIndex(0);
    setDeviceName('');
    setAppPrinter('');
    setError('');
    setWidth(getPrinter().widthMm ? String(getPrinter().widthMm) : '');
    setAutoBill(getPrinter().autoPrintBill === true);
    setAutoKot(getPrinter().autoPrintKot === true);
  }, [open]);

  if (!open) return null;

  const route = options[index] ?? 'browser';
  const iosOnlyBrowser = device.kind === 'ios' && options.every((o) => o === 'browser');
  const paired = route === 'app' ? listPaired() : [];

  const cancel = () => {
    try {
      if (before.current === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, before.current);
    } catch {
      // storage blocked
    }
    onClose?.(false);
  };

  const next = () => {
    setError('');
    setDeviceName('');
    setStep(NEEDS_CHOOSE.includes(route) ? 'choose' : 'test');
  };

  const choose = async () => {
    setError('');
    setBusy(true);
    try {
      const name = route === 'ble' ? await chooseBlePrinter() : await chooseSerialPrinter();
      setDeviceName(name || '');
      if (!name) setError(tr(t, 'printer.noneChosen', 'No printer chosen. Check it is on and close by.'));
    } catch {
      setError(tr(t, 'printer.noneChosen', 'No printer chosen. Check it is on and close by.'));
    } finally {
      setBusy(false);
    }
  };

  const printTest = async () => {
    setBusy(true);
    setError('');
    const extra = route === 'app' ? { appPrinter } : {};
    setPrinter({ route, widthMm: width === '' ? null : Number(width), ...extra });
    try {
      await printDocument({ kind: 'test', showToast, t });
      setStep('result');
    } finally {
      setBusy(false);
    }
  };

  const saveIos = () => {
    setPrinter({ route: 'browser' });
    onClose?.(true);
  };

  const yes = () => {
    showToast(tr(t, 'printer.ready', 'Printer ready. Print bill now prints with one click.'));
    onClose?.(true);
  };

  const tryOther = () => {
    setIndex((i) => Math.min(i + 1, options.length - 1));
    setStep('how');
    setError('');
  };

  const help = (name) => tr(t, `printer.help.${name}`, '');
  const tips = route === 'ble'
    ? tr(t, 'printer.tips.ble', 'Try Chunk size 100, then 20, on the Printer card.')
    : route === 'serial'
      ? tr(t, 'printer.tips.serial', 'Try Speed 9600, 19200 or 115200 on the Printer card.')
      : tr(t, 'printer.tips.other', 'Check the paper and that the printer is on, or try another way.');

  return (
    <div className="pos-overlay">
      <div className="pos-dialog" role="dialog" aria-modal="true" aria-labelledby="printer-setup-title">
        <DialogHeader id="printer-setup-title" title={tr(t, 'printer.setup', 'Set up printer')} onClose={cancel} />
        {iosOnlyBrowser ? (
          <>
            <p className="mb-0">{tr(t, 'printer.iosHelp', 'iPhone and iPad cannot print to Bluetooth printers from the browser. Use the print window, or print from the shop PC.')}</p>
            <div className="pos-dialog-actions">
              <button type="button" className="btn btn-primary" onClick={saveIos}>{tr(t, 'common.ok', 'OK')}</button>
            </div>
          </>
        ) : step === 'how' ? (
          <>
            <fieldset className="d-flex flex-column gap-2 mb-0">
              <legend className="h6">{tr(t, 'printer.setupHow', 'How is the printer connected?')}</legend>
              {options.map((name, i) => (
                <label key={name} className="pos-setup-choice d-flex flex-column gap-1 p-2 border rounded">
                  <span>
                    <input type="radio" name="printer-setup-route" value={name} checked={i === index} onChange={() => setIndex(i)} />{' '}
                    <strong>{labels[name] ?? name}</strong>
                    {i === 0 && <span className="badge bg-success ms-2">{tr(t, 'printer.recommended', 'Recommended for this device')}</span>}
                  </span>
                  {help(name) && <span className="pos-hint">{help(name)}</span>}
                </label>
              ))}
            </fieldset>
            <div className="pos-dialog-actions">
              <button type="button" className="btn btn-outline-secondary" onClick={cancel}>{tr(t, 'common.cancel', 'Cancel')}</button>
              <button type="button" className="btn btn-primary" onClick={next}>{tr(t, 'printer.next', 'Next')}</button>
            </div>
          </>
        ) : step === 'choose' ? (
          <>
            <h3 className="h6 mb-0">{tr(t, 'printer.step.choose', 'Choose printer')}</h3>
            {route === 'app' ? (
              paired.length === 0 ? (
                <p className="mb-0">{tr(t, 'printer.noPaired', 'No paired printers. Pair the printer in Android Bluetooth settings first.')}</p>
              ) : (
                <div>
                  <label htmlFor="setup-app-printer" className="form-label">{tr(t, 'printer.pickPaired', 'Choose a paired printer')}</label>
                  <select id="setup-app-printer" className="form-select" value={appPrinter}
                    onChange={(e) => { setAppPrinter(e.target.value); setDeviceName(paired.find((d) => d.address === e.target.value)?.name ?? ''); }}>
                    <option value="" disabled>-</option>
                    {paired.map((d) => <option key={d.address} value={d.address}>{d.name}</option>)}
                  </select>
                </div>
              )
            ) : (
              <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={choose}>{tr(t, 'printer.choose', 'Choose printer')}</button>
            )}
            {deviceName && <p className="mb-0">{tr(t, 'printer.chosen', `Printer: ${deviceName}`, { name: deviceName })}</p>}
            {error && <p className="text-danger mb-0" role="alert">{error}</p>}
            <div className="pos-dialog-actions">
              <button type="button" className="btn btn-outline-secondary" onClick={() => setStep('how')}>{tr(t, 'common.back', 'Back')}</button>
              <button type="button" className="btn btn-primary" disabled={!deviceName} onClick={() => setStep('test')}>{tr(t, 'printer.next', 'Next')}</button>
            </div>
          </>
        ) : step === 'test' ? (
          <>
            <div>
              <label htmlFor="setup-width" className="form-label">{tr(t, 'printer.width', 'Paper width')}</label>
              <select id="setup-width" className="form-select" value={width} onChange={(e) => setWidth(e.target.value)}>
                <option value="">{tr(t, 'printer.width.shop', 'Use the shop setting')}</option>
                <option value="58">{tr(t, 'printer.width.58', '58 mm')}</option>
                <option value="80">{tr(t, 'printer.width.80', '80 mm')}</option>
              </select>
            </div>
            <div className="pos-dialog-actions">
              <button type="button" className="btn btn-outline-secondary" onClick={cancel}>{tr(t, 'common.cancel', 'Cancel')}</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={printTest}>{tr(t, 'printer.printTest', 'Print test')}</button>
            </div>
          </>
        ) : step === 'result' ? (
          <>
            <p className="mb-0">{tr(t, 'printer.printedOk', 'Did it print clearly?')}</p>
            {route !== 'browser' && (
              <div className="d-flex flex-column gap-1">
                <div className="form-check d-flex align-items-center gap-2" style={{ minHeight: 44 }}>
                  <input id="setup-auto-bill" type="checkbox" className="form-check-input mt-0" checked={autoBill}
                    onChange={(e) => { setAutoBill(e.target.checked); setPrinter({ autoPrintBill: e.target.checked }); }} />
                  <label htmlFor="setup-auto-bill" className="form-check-label">{tr(t, 'printer.autoBill', 'Print the bill as soon as it is paid')}</label>
                </div>
                <div className="form-check d-flex align-items-center gap-2" style={{ minHeight: 44 }}>
                  <input id="setup-auto-kot" type="checkbox" className="form-check-input mt-0" checked={autoKot}
                    onChange={(e) => { setAutoKot(e.target.checked); setPrinter({ autoPrintKot: e.target.checked }); }} />
                  <label htmlFor="setup-auto-kot" className="form-check-label">{tr(t, 'printer.autoKot', 'Print the KOT as soon as the order is placed')}</label>
                </div>
                <p className="pos-hint mb-0">{tr(t, 'printer.autoLater', 'You can change these later on the Printer card.')}</p>
              </div>
            )}
            <div className="pos-dialog-actions">
              <button type="button" className="btn btn-outline-secondary" onClick={() => setStep('tips')}>{tr(t, 'printer.no', 'No')}</button>
              <button type="button" className="btn btn-primary" onClick={yes}>{tr(t, 'printer.yesSave', 'Yes, save')}</button>
            </div>
          </>
        ) : null}
        {step === 'tips' && !iosOnlyBrowser && (
          <>
            <p className="mb-0" role="status">{tips}</p>
            <div className="pos-dialog-actions">
              <button type="button" className="btn btn-outline-secondary" onClick={cancel}>{tr(t, 'common.cancel', 'Cancel')}</button>
              <button type="button" className="btn btn-primary" onClick={tryOther}>{tr(t, 'printer.tryOther', 'Try another way')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
