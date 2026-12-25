import React, { useEffect, useState } from 'react';
import { isGroceryOnly, useCapabilities } from '../CapabilityContext';
import { useT } from '../i18n/I18nContext';
import { loadWindowsApp, versionText } from './about';

// The two apps' own names, the same in every language.
const NAMES = { restaurant: 'AllInOne POS Restaurant', grocery: 'AllInOne POS Grocery' };

// WIN1c: the Windows app downloads on the About page, the one made for this kind of business first. Nothing shows when
// the server has no installers.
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
  const cloud = app.installers.filter((i) => !i.shop).sort((a, b) => Number(b.edition === mine) - Number(a.edition === mine));
  if (cloud.length === 0) return null;
  return (
    <div className="mt-3" data-testid="windows-app-links">
      <h3 className="h6 mb-1">{t('about.windowsApp')} <span className="text-body-secondary fw-normal">{versionText(app.version)}</span></h3>
      <p className="text-body-secondary mb-2">{t('about.windowsHint')} <a href="/api/public/guide/16-windows-app">{t('about.windowsGuide')}</a></p>
      <div className="d-flex flex-wrap gap-2">
        {cloud.map((i) => (
          <a key={i.edition} className={`btn px-4 ${i.edition === mine ? 'btn-success' : 'btn-outline-secondary'}`} href={i.url} download>
            {NAMES[i.edition]} ({Math.max(1, Math.round(i.size / 1048576))} MB)
          </a>
        ))}
      </div>
    </div>
  );
}
