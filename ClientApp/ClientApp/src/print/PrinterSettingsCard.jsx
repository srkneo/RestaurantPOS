import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { getPrinter, setPrinter } from './printerSetting';
import { availableRoutes, printDocument } from './directPrint';
import { ANDROID_APP_RELEASES_URL } from './routes/androidApp';

export default function PrinterSettingsCard() {
  const t = useT();
  const { showToast } = useToast();
  const [setting, setSetting] = useState(() => getPrinter());
  const routes = availableRoutes(t);

  const onRouteChange = (e) => {
    setSetting(setPrinter({ route: e.target.value }));
  };

  const onWidthChange = (e) => {
    const v = e.target.value;
    setSetting(setPrinter({ widthMm: v === '' ? null : Number(v) }));
  };

  const routeValue = routes.some((r) => r.name === setting.route) ? setting.route : 'browser';

  return (
    <section className="pos-card p-3 mt-3 d-flex flex-column gap-3" style={{ maxWidth: 560 }} aria-labelledby="printer-device-title">
      <h2 id="printer-device-title" className="h5 mb-0">{t('printer.title')}</h2>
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
      <div>
        <label htmlFor="printer-width" className="form-label">{t('printer.width')}</label>
        <select id="printer-width" className="form-select" value={setting.widthMm ?? ''} onChange={onWidthChange}>
          <option value="">{t('printer.width.shop')}</option>
          <option value="58">{t('printer.width.58')}</option>
          <option value="80">{t('printer.width.80')}</option>
        </select>
      </div>
      <p className="pos-hint mb-0">{t('printer.deviceOnly')}</p>
      <div>
        <button type="button" className="btn btn-outline-primary px-4" onClick={() => printDocument({ kind: 'test', showToast, t })}>
          {t('printer.test')}
        </button>
      </div>
    </section>
  );
}
