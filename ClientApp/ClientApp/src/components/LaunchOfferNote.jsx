import React from 'react';
import { useT } from '../i18n/I18nContext';

const rupees = (value) => '₹' + Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

// LCH1a/LCH1b (Mahesh, 15 Dec 2026): the launch offer line on the public pricing and signup pages. The server sends
// `launch` only while places are left; anything else shows nothing.
export default function LaunchOfferNote({ launch, className = '' }) {
  const t = useT();
  if (!launch || typeof launch.left !== 'number' || launch.left <= 0) return null;
  return (
    <p className={`pos-launch-note border border-success rounded px-3 py-2 ${className}`.trim()} role="note">
      <span className="fw-semibold">{t('launch.title')}</span>{' '}
      {t('launch.note', { places: launch.places, monthly: rupees(launch.monthly), left: launch.left })}
    </p>
  );
}
