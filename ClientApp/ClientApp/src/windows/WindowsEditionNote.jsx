import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { isGroceryOnly, useCapabilities } from '../CapabilityContext';
import { useT } from '../i18n/I18nContext';
import { isOtherEdition, windowsEdition } from './windowsApp';

const CLOSED = 'pos.windowsEditionNote';

// WIN1a: the Restaurant app opened by a grocery store (or the other way round) says so once, with the way to the right app.
// It never blocks anything. Closed with x, it stays away until the app is opened again.
export default function WindowsEditionNote() {
  const t = useT();
  const features = useCapabilities();
  const [closed, setClosed] = useState(() => {
    try { return sessionStorage.getItem(CLOSED) === '1'; } catch { return false; }
  });
  const edition = windowsEdition();
  if (closed || !edition || features.keys === null || !isOtherEdition(edition, isGroceryOnly(features))) return null;
  const close = () => {
    try { sessionStorage.setItem(CLOSED, '1'); } catch { /* storage blocked: closed for this page only */ }
    setClosed(true);
  };
  return (
    <div className="alert alert-info rounded-0 mb-0 py-2 d-flex flex-wrap align-items-center gap-2 d-print-none" role="status" data-testid="windows-edition-note">
      <span>{t(`windows.otherEdition.${edition}`)} <Link to="/about">{t('windows.getOther')}</Link></span>
      <button type="button" className="btn-close ms-auto" aria-label={t('common.close')} onClick={close} />
    </div>
  );
}
