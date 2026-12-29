import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useGroceryOnly } from '../CapabilityContext';
import { useToast } from '../ui/ToastContext';
import { getPrinter, setPrinter } from './printerSetting';
import { availableRoutes, printDocument } from './directPrint';
import { ANDROID_APP_RELEASES_URL } from './routes/androidApp';
import { chooseBlePrinter, BLE_SPEEDS, speedOf } from './routes/ble';
import { chooseSerialPrinter, BAUD_RATES, DEFAULT_BAUD } from './routes/serial';
import { onShopPcChange, refreshShopPc } from './routes/shopPc';
import ShopPrinterSettings from './ShopPrinterSettings';
import PrinterSetupWizard from './PrinterSetupWizard';
import { listPaired, preferAppRoute } from './routes/app';
import { onPhoneAlone } from '../phone/where';
import PhonePairHelp from '../phone/PhonePairHelp';
import { preferWindowsRoute } from './routes/windowsApp';
import WindowsPrinterPick from './WindowsPrinterPick';
import KotPrinterPick from './KotPrinterPick';

export default function PrinterSettingsCard() {
  const t = useT();
  const groceryOnly = useGroceryOnly();
  const { showToast } = useToast();
  const [setting, setSetting] = useState(() => { preferAppRoute(); preferWindowsRoute(); return getPrinter(); });
  const lookAgain = useCallback(() => setSetting({ ...getPrinter() }), []);
  const [, setShopPcSeen] = useState(0);
  const [setupOpen, setSetupOpen] = useState(false);
  // PRN4: ask the server once whether a shop PC printer exists (after the page's own requests), then list it.
  useEffect(() => {
    const off = onShopPcChange(() => setShopPcSeen((n) => n + 1));
    const timer = setTimeout(() => { refreshShopPc(); }, 0);
    return () => { off(); clearTimeout(timer); };
  }, []);
  const routes = availableRoutes(t);

  const onRouteChange = (e) => {
    setSetting(setPrinter({ route: e.target.value }));
  };

  const onWidthChange = (e) => {
    const v = e.target.value;
    setSetting(setPrinter({ widthMm: v === '' ? null : Number(v) }));
  };

  // BILL1b3: empty = print in the shop's Bill and KOT language.
  const onLangChange = (e) => {
    const v = e.target.value;
    setSetting(setPrinter({ lang: v === '' ? null : v }));
  };

  const onChooseBle = async () => {
    try {
      await chooseBlePrinter();
      setSetting(getPrinter());
    } catch (err) {
      if (err && err.name === 'NotFoundError') return; // the Bluetooth list was closed without choosing
      const msg = t('printer.failed');
      showToast(msg === 'printer.failed' ? 'Could not print. Check the printer is on and paired.' : msg, 'error');
    }
  };

  // PRN7a: Bluetooth speed (Safe 20 / Normal 100 / Fast 180 bytes a chunk) replaces the raw chunk size.
  const onSpeedChange = (e) => {
    setSetting(setPrinter({ bleSpeed: e.target.value }));
  };

  const onChooseSerial = async () => {
    try {
      await chooseSerialPrinter();
      setSetting(getPrinter());
    } catch (err) {
      if (err && err.name === 'NotFoundError') return; // the port list was closed without choosing
      const msg = t('printer.failed');
      showToast(msg === 'printer.failed' ? 'Could not print. Check the printer is on and paired.' : msg, 'error');
    }
  };

  const onBaudChange = (e) => {
    setSetting(setPrinter({ baud: Number(e.target.value) }));
  };

  const routeValue = routes.some((r) => r.name === setting.route) ? setting.route : 'browser';

  return (
    <section className="pos-card p-3 mt-3 d-flex flex-column gap-3" style={{ maxWidth: 560 }} aria-labelledby="printer-device-title">
      <h2 id="printer-device-title" className="h5 mb-0">{t('printer.title')}</h2>
      <div>
        <button type="button" className="btn btn-primary" onClick={() => setSetupOpen(true)}>{t('printer.setup')}</button>
      </div>
      <PrinterSetupWizard open={setupOpen} onClose={() => { setSetupOpen(false); setSetting(getPrinter()); }} />
      <div>
        <label htmlFor="printer-route" className="form-label">{t('printer.route')}</label>
        <select id="printer-route" className="form-select" value={routeValue} onChange={onRouteChange}>
          {routes.map((r) => <option key={r.name} value={r.name}>{r.label}</option>)}
        </select>
      </div>
      {routeValue === 'android-app' && (
        <div className="pos-hint mb-0">
          <p className="mb-1">{t('printer.androidHelp')}</p>
          <a href={ANDROID_APP_RELEASES_URL} target="_blank" rel="noopener noreferrer">
            {t('printer.androidDownload')}
          </a>
        </div>
      )}
      {routeValue === 'ble' && (
        <div className="pos-hint mb-0 d-flex flex-column gap-2">
          <p className="mb-0">{t('printer.bleHelp')}</p>
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <button type="button" className="btn btn-outline-primary" onClick={onChooseBle}>
              {t('printer.choose')}
            </button>
            <span data-testid="ble-printer-name">
              {setting.deviceName
                ? t('printer.chosen', { name: setting.deviceName })
                : t('printer.notFound')}
            </span>
          </div>
          <div>
            <label htmlFor="printer-ble-speed" className="form-label">{t('printer.bleSpeed')}</label>
            <select id="printer-ble-speed" className="form-select" value={speedOf(setting)} onChange={onSpeedChange}>
              {Object.keys(BLE_SPEEDS).map((s) => <option key={s} value={s}>{t(`printer.bleSpeed.${s}`)}</option>)}
            </select>
            <p className="pos-hint mb-0 mt-1">{t('printer.bleSpeedHelp')}</p>
          </div>
        </div>
      )}
      {routeValue === 'app' && (() => {
        // APP1a1: printers paired in Android Bluetooth settings, from the AllInOne POS app.
        const paired = listPaired();
        return (
          <div className="pos-hint mb-0 d-flex flex-column gap-2">
            {paired.length === 0 ? (
              onPhoneAlone() ? <PhonePairHelp onLook={lookAgain} /> : <p className="mb-0">{t('printer.noPaired')}</p>
            ) : (
              <div>
                <label htmlFor="printer-app-device" className="form-label">{t('printer.pickPaired')}</label>
                <select id="printer-app-device" className="form-select" value={setting.appPrinter ?? ''}
                  onChange={(e) => setSetting(setPrinter({ appPrinter: e.target.value }))}>
                  <option value="" disabled>-</option>
                  {paired.map((d) => <option key={d.address} value={d.address}>{d.name}</option>)}
                </select>
              </div>
            )}
          </div>
        );
      })()}
      {routeValue === 'windows-app' && <WindowsPrinterPick id="printer" value={setting} onChange={(next) => setSetting(setPrinter(next))} />}
      {routeValue === 'serial' && (
        <div className="pos-hint mb-0 d-flex flex-column gap-2">
          <p className="mb-0">{t('printer.serialHelp')}</p>
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <button type="button" className="btn btn-outline-primary" onClick={onChooseSerial}>
              {t('printer.choose')}
            </button>
            <span data-testid="serial-printer-name">
              {setting.serialLabel
                ? t('printer.chosen', { name: setting.serialLabel })
                : t('printer.serialNotFound')}
            </span>
          </div>
          <div>
            <label htmlFor="printer-baud" className="form-label">{t('printer.baud')}</label>
            <select id="printer-baud" className="form-select" value={setting.baud ?? DEFAULT_BAUD} onChange={onBaudChange}>
              {BAUD_RATES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>
      )}
      <div>
        <label htmlFor="printer-width" className="form-label">{t('printer.width')}</label>
        <select id="printer-width" className="form-select" value={setting.widthMm ?? ''} onChange={onWidthChange}>
          <option value="">{t('printer.width.shop')}</option>
          <option value="58">{t('printer.width.58')}</option>
          <option value="80">{t('printer.width.80')}</option>
        </select>
      </div>
      {/* BILL1b3: bills, KOTs and reports printed from this device use this language; empty = the shop setting. */}
      <div>
        <label htmlFor="printer-lang" className="form-label">{t('printer.lang')}</label>
        <select id="printer-lang" className="form-select" value={setting.lang ?? ''} onChange={onLangChange}>
          <option value="">{t('printer.width.shop')}</option>
          <option value="en">{t('billing.lang.en')}</option>
          <option value="gu">{t('billing.lang.gu')}</option>
          <option value="hi">{t('billing.lang.hi')}</option>
        </select>
      </div>
      {routeValue === 'browser' ? (
        <p className="pos-hint mb-0">{t('printer.autoNeedsDirect')}</p>
      ) : (
        <div className="d-flex flex-column gap-1">
          <KotPrinterPick setting={setting} showKot={!groceryOnly} onChange={(next) => setSetting(setPrinter(next))} />
          <div className="form-check d-flex align-items-center gap-2" style={{ minHeight: 44 }}>
            <input id="printer-auto-bill" type="checkbox" className="form-check-input mt-0" checked={setting.autoPrintBill === true}
              onChange={(e) => setSetting(setPrinter({ autoPrintBill: e.target.checked }))} />
            <label htmlFor="printer-auto-bill" className="form-check-label">{t('printer.autoBill')}</label>
          </div>
          {!groceryOnly && <div className="form-check d-flex align-items-center gap-2" style={{ minHeight: 44 }}>
            <input id="printer-auto-kot" type="checkbox" className="form-check-input mt-0" checked={setting.autoPrintKot === true}
              onChange={(e) => setSetting(setPrinter({ autoPrintKot: e.target.checked }))} />
            <label htmlFor="printer-auto-kot" className="form-check-label">{t('printer.autoKot')}</label>
          </div>}
        </div>
      )}
      <p className="pos-hint mb-0">{t('printer.deviceOnly')}</p>
      <div>
        <button type="button" className="btn btn-outline-primary px-4" onClick={() => printDocument({ kind: 'test', showToast, t })}>
          {t('printer.test')}
        </button>
      </div>
      <ShopPrinterSettings />
    </section>
  );
}
