import React, { useEffect, useState } from 'react';
import { isGroceryOnly, useCapabilities } from '../CapabilityContext';
import { useT } from '../i18n/I18nContext';
import { loadWindowsApp, versionText } from './about';

// The two apps' own names, the same in every language.
const NAMES = { restaurant: 'AllInOne POS Restaurant', grocery: 'AllInOne POS Grocery' };

// WIN1c: the Windows app downloads on the About page, the one made for this kind of business first. Nothing shows when
// the server has no installers. WIN2c: the shop PC installers (server and bills on the PC, no internet) below them.
export default function WindowsAppLinks() {
  const t = useT();
  const features = useCapabilities();
  const [app, setApp] = useState(null);

  useEffect(() => {
    let alive = true;
    loadWindowsApp().then((found) => { if (alive) setApp(found); });
    return () => { alive = false; };
  }, []);

  if (!app) return null;
  const mine = isGroceryOnly(features) ? 'grocery' : 'restaurant';
  const of = (shop) => app.installers.filter((i) => i.shop === shop).sort((a, b) => Number(b.edition === mine) - Number(a.edition === mine));
  const links = (list) => (
    <div className="d-flex flex-wrap gap-2">
      {list.map((i) => (
        <a key={i.edition} className={`btn px-4 ${i.edition === mine && !i.shop ? 'btn-success' : 'btn-outline-secondary'}`} href={i.url} download>
          {NAMES[i.edition]}{i.shop && ' Shop PC'} ({Math.max(1, Math.round(i.size / 1048576))} MB)
        </a>
      ))}
    </div>
  );
  const shopPc = of(true);
  return (
    <div className="mt-3" data-testid="windows-app-links">
      <h3 className="h6 mb-1">{t('about.windowsApp')} <span className="text-body-secondary fw-normal">{versionText(app.version)}</span></h3>
      <p className="text-body-secondary mb-2">{t('about.windowsHint')} <a href="/api/public/guide/16-windows-app">{t('about.windowsGuide')}</a></p>
      {links(of(false))}
      {shopPc.length > 0 && (
        <>
          <p className="text-body-secondary mt-3 mb-2">{t('about.shopPcHint')} <a href="/api/public/guide/17-windows-shop-pc">{t('about.windowsGuide')}</a></p>
          {links(shopPc)}
        </>
      )}
    </div>
  );
}
