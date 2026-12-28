import React, { useEffect, useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMoon, faSun } from '@fortawesome/free-solid-svg-icons';
import { useT } from '../i18n/I18nContext';
import { applyTheme, isDark, setDark } from './themeMode';

// Another page: some are always light.
export function ThemeOfPage() {
  const { pathname } = useLocation();
  useLayoutEffect(() => applyTheme(pathname), [pathname]);
  return null;
}

// DARK1: the moon makes the screens of this device dark, the sun makes them light again.
export default function ThemeSwitch() {
  const t = useT();
  const [dark, setState] = useState(isDark);
  useEffect(() => {
    const again = () => setState(isDark());
    window.addEventListener('storage', again);
    return () => window.removeEventListener('storage', again);
  }, []);
  const label = t(dark ? 'theme.light' : 'theme.dark');
  return (
    <button type="button" className="btn btn-outline-secondary btn-sm px-2" title={label} aria-label={label} onClick={() => { setDark(!dark); setState(!dark); }}>
      <FontAwesomeIcon icon={dark ? faSun : faMoon} fixedWidth aria-hidden="true" />
    </button>
  );
}
