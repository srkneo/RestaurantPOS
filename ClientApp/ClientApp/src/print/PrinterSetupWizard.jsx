import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useGroceryOnly } from '../CapabilityContext';
import { useToast } from '../ui/ToastContext';
import DialogHeader from '../ui/DialogHeader';
import { availableRoutes, printDocument } from './directPrint';
import { getPrinter, setPrinter } from './printerSetting';
import {
  detectDevice, recommendedRoutes, NEEDS_CHOOSE, USB_PC, UNSURE, connectionChoices, defaultChoice, routeForChoice,
} from './detectDevice';
import { chooseBlePrinter } from './routes/ble';
import { chooseSerialPrinter } from './routes/serial';
import { listPaired } from './routes/app';
import { onPhoneAlone } from '../phone/where';
import PhonePairHelp from '../phone/PhonePairHelp';
import WindowsPrinterPick from './WindowsPrinterPick';

// PRN5a: "Set up printer" in three steps: how is it connected (recommended first), choose the printer once, test print.
// PRN6: the first question names the connection. A USB printer installed in Windows prints through the print window (a
// website cannot see Windows printers), so 'USB cable to this computer' goes straight to the test print and never opens
// the serial or Bluetooth chooser. 'Not sure' keeps the PRN5a try-in-order flow.
// Cancel puts this device's printer setting back as it was.
const KEY = 'pos.printer';
const USB_TIPS = 'In the print window choose your printer, Paper size 58 or 80 mm, Margins None and turn Background graphics on. To print without the window: make it the Windows default printer and start Chrome with --kiosk-printing.';

const tr = (t, key, fallback, vars) => {
  const v = t(key, vars);
  return v === key ? fallback : v;
};

function tipsFor(t, choice, route) {
  if (choice === USB_PC) return tr(t, 'printer.tips.usb', USB_TIPS);
  if (route === 'ble') return tr(t, 'printer.tips.ble', 'It printed at Bluetooth speed Safe. Check the paper and that the printer is close by, or try another way.');
  if (route === 'serial') return tr(t, 'printer.tips.serial', 'Try Speed 9600, 19200 or 115200 on the Printer card.');
  return tr(t, 'printer.tips.other', 'Check the paper and that the printer is on, or try another way.');
}

export default function PrinterSetupWizard({ open, onClose }) {
  const t = useT();
  const groceryOnly = useGroceryOnly();
  const { showToast } = useToast();
  const before = useRef(null);
  const device = useMemo(() => detectDevice(), [open]);
  const options = useMemo(() => {
    const names = availableRoutes(t).map((r) => r.name);
    return recommendedRoutes(device, names);
  }, [device, t, open]);
  const choices = useMemo(() => connectionChoices(device, options), [device, options]);
  const labels = useMemo(() => Object.fromEntries(availableRoutes(t).map((r) => [r.name, r.label])), [t, open]);
  const [step, setStep] = useState('how');
  const [choice, setChoice] = useState('');
  const [tryIndex, setTryIndex] = useState(0);
  const [deviceName, setDeviceName] = useState('');
  const [appPrinter, setAppPrinter] = useState('');
  const [windowsPrinter, setWindowsPrinter] = useState({});
  const [width, setWidth] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // PRN5b2: the auto-print boxes on the last step (saved at once; Cancel puts the whole setting back).
  const [autoBill, setAutoBill] = useState(false);
  const [autoKot, setAutoKot] = useState(false);
  // PRN7a: a Bluetooth test that did not print clearly is printed once more at Bluetooth speed Safe first.
  const [safeRetried, setSafeRetried] = useState(false);
  const [retryNote, setRetryNote] = useState('');
  const [, setLooked] = useState(0);
  const lookAgain = useCallback(() => setLooked((n) => n + 1), []);

  useEffect(() => {
    if (!open) return;
    try { before.current = localStorage.getItem(KEY); } catch { before.current = null; }
    setStep('how');
    setChoice('');
    setTryIndex(0);
    setDeviceName('');
    setAppPrinter('');
    setWindowsPrinter({});
    setError('');
    setWidth(getPrinter().widthMm ? String(getPrinter().widthMm) : '');
    setAutoBill(getPrinter().autoPrintBill === true);
    setAutoKot(getPrinter().autoPrintKot === true);
    setSafeRetried(false);
    setRetryNote('');
  }, [open]);

  if (!open) return null;

  // The highlighted choice keeps the detectDevice.js order until the user picks another one.
  const recommended = defaultChoice(device, options);
  const current = choices.includes(choice) ? choice : recommended;
  const route = routeForChoice(current, options, tryIndex);
  const iosOnlyBrowser = device.kind === 'ios' && options.every((o) => o === 'browser');
  const paired = route === 'app' ? listPaired() : [];
  const label = (name) => tr(t, `printer.conn.${name}`, labels[name] ?? name);

  const cancel = () => {
    try {
      if (before.current === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, before.current);
    } catch {
      // storage blocked
    }
    onClose?.(false);
  };

  const pick = (name) => {
    setChoice(name);
    setTryIndex(0);
  };

  const next = () => {
    setError('');
    setDeviceName('');
    setWindowsPrinter({});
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
    const extra = { app: { appPrinter }, 'windows-app': windowsPrinter };
    setPrinter({ route, widthMm: width === '' ? null : Number(width), ...extra[route] });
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

  const notClear = async () => {
    if (route === 'ble' && !safeRetried) {
      setSafeRetried(true);
      setPrinter({ bleSpeed: 'safe' });
      setRetryNote(tr(t, 'printer.bleSafeRetry', 'Printing the test again at Bluetooth speed Safe.'));
      await printTest();
      return;
    }
    setRetryNote('');
    setStep('tips');
  };

  // Not sure: the next way in the PRN5a order. A named connection: the next choice in the list (never Not sure).
  const tryOther = () => {
    setSafeRetried(false);
    setRetryNote('');
    if (current === UNSURE) {
      setTryIndex((i) => Math.min(i + 1, options.length - 1));
    } else {
      const following = choices[choices.indexOf(current) + 1];
      if (following && following !== UNSURE) setChoice(following);
    }
    setStep('how');
    setError('');
  };

  const help = (name) => tr(t, `printer.help.${name}`, '');
  const tips = tipsFor(t, current, route);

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
              <legend className="h6">{tr(t, 'printer.setupHow', 'How is your printer connected?')}</legend>
              {choices.map((name) => (
                <label key={name} className="pos-setup-choice d-flex flex-column gap-1 p-2 border rounded">
                  <span>
                    <input type="radio" name="printer-setup-route" value={name} checked={name === current} onChange={() => pick(name)} />{' '}
                    <strong>{label(name)}</strong>
                    {name === recommended && <span className="badge bg-success ms-2">{tr(t, 'printer.recommended', 'Recommended for this device')}</span>}
                  </span>
                  {help(name) && <span className="pos-hint">{help(name)}</span>}
                </label>
              ))}
            </fieldset>
            {current === UNSURE && (
              <p className="pos-hint mb-0">{tr(t, 'printer.unsureNext', `We will try: ${label(route)}`, { name: label(route) })}</p>
            )}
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
                onPhoneAlone() ? <PhonePairHelp onLook={lookAgain} /> : <p className="mb-0">{tr(t, 'printer.noPaired', 'No paired printers. Pair the printer in Android Bluetooth settings first.')}</p>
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
            ) : route === 'windows-app' ? (
              <WindowsPrinterPick id="setup" value={windowsPrinter}
                onChange={(next) => { setWindowsPrinter(next); setDeviceName(next.windowsPrinter); }} />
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
            {current === USB_PC && <p className="pos-hint mb-0">{tr(t, 'printer.tips.usb', USB_TIPS)}</p>}
            <div className="pos-dialog-actions">
              <button type="button" className="btn btn-outline-secondary" onClick={cancel}>{tr(t, 'common.cancel', 'Cancel')}</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={printTest}>{tr(t, 'printer.printTest', 'Print test')}</button>
            </div>
          </>
        ) : step === 'result' ? (
          <>
            {retryNote && <p className="pos-hint mb-0">{retryNote}</p>}
            <p className="mb-0">{tr(t, 'printer.printedOk', 'Did it print clearly?')}</p>
            {route !== 'browser' && (
              <div className="d-flex flex-column gap-1">
                <div className="form-check d-flex align-items-center gap-2" style={{ minHeight: 44 }}>
                  <input id="setup-auto-bill" type="checkbox" className="form-check-input mt-0" checked={autoBill}
                    onChange={(e) => { setAutoBill(e.target.checked); setPrinter({ autoPrintBill: e.target.checked }); }} />
                  <label htmlFor="setup-auto-bill" className="form-check-label">{tr(t, 'printer.autoBill', 'Print the bill as soon as it is paid')}</label>
                </div>
                {!groceryOnly && <div className="form-check d-flex align-items-center gap-2" style={{ minHeight: 44 }}>
                  <input id="setup-auto-kot" type="checkbox" className="form-check-input mt-0" checked={autoKot}
                    onChange={(e) => { setAutoKot(e.target.checked); setPrinter({ autoPrintKot: e.target.checked }); }} />
                  <label htmlFor="setup-auto-kot" className="form-check-label">{tr(t, 'printer.autoKot', 'Print the KOT as soon as the order is placed')}</label>
                </div>}
                <p className="pos-hint mb-0">{tr(t, 'printer.autoLater', 'You can change these later on the Printer card.')}</p>
              </div>
            )}
            <div className="pos-dialog-actions">
              <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={() => { void notClear(); }}>{tr(t, 'printer.no', 'No')}</button>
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
