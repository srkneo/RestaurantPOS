import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { availableRoutes } from './directPrint';
import { detectDevice, recommendedRoutes, DIRECT_ROUTES } from './detectDevice';
import { onShopPcChange, refreshShopPc } from './routes/shopPc';
import PrinterSetupWizard from './PrinterSetupWizard';

// PRN5a: on the POS, invite the till to set up one-click printing when this device has a direct printer route but
// still prints through the browser window. "Not now" hides it on this device for 30 days.
export const HIDE_KEY = 'pos.printer.bannerHiddenUntil';
export const HIDE_DAYS = 30;
const TILL = ['cashier', 'manager', 'admin'];

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

export function shouldShowPrinterBanner({ roles = [], device, availableNames = [], setting = null, now = Date.now() }) {
  if (!TILL.some((r) => roles.includes(r))) return false;
  const direct = recommendedRoutes(device, availableNames).filter((n) => DIRECT_ROUTES.includes(n));
  if (direct.length === 0) return false;
  const hiddenUntil = Number(readJson(HIDE_KEY) ?? 0);
  if (hiddenUntil > now) return false;
  return setting === null || !setting.route || setting.route === 'browser';
}

export default function PrinterSetupBanner({ roles }) {
  const t = useT();
  const [, setSeen] = useState(0);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const off = onShopPcChange(() => setSeen((n) => n + 1));
    const timer = setTimeout(() => { refreshShopPc(); }, 0);
    return () => { off(); clearTimeout(timer); };
  }, []);

  const show = !hidden && shouldShowPrinterBanner({
    roles,
    device: detectDevice(),
    availableNames: availableRoutes(t).map((r) => r.name),
    setting: readJson('pos.printer'),
  });

  const text = (key, fallback) => { const v = t(key); return v === key ? fallback : v; };

  const notNow = () => {
    try { localStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_DAYS * 24 * 60 * 60 * 1000)); } catch { /* storage blocked */ }
    setHidden(true);
  };

  return (
    <>
      {show && (
        <div className="pos-printer-banner d-flex align-items-center gap-2 flex-wrap p-2 mb-2 border rounded" role="status" data-testid="printer-banner">
          <span>{text('printer.banner', 'Print bills with one click.')}</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>{text('printer.setup', 'Set up printer')}</button>
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={notNow}>{text('printer.notNow', 'Not now')}</button>
        </div>
      )}
      <PrinterSetupWizard open={open} onClose={(saved) => { setOpen(false); if (saved) setHidden(true); else setSeen((n) => n + 1); }} />
    </>
  );
}
