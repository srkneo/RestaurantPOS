import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';

const formatDate = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

// LCH1b (Mahesh, 15 Dec 2026): one line on /platform with the launch offer places taken, and who has it.
// Shows nothing until the server answers with a launch offer status.
export default function LaunchOfferLine() {
  const t = useT();
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/platform/launch-offer')
      .then((res) => (res && res.ok ? res.json() : null))
      .then((data) => { if (alive && data && typeof data.places === 'number' && Array.isArray(data.businesses)) setStatus(data); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!status || (status.places <= 0 && status.taken <= 0)) return null;
  return (
    <section className="pos-launch-line mb-3 small" aria-label={t('platform.launchTitle')}>
      <p className="mb-1">
        <span className="badge bg-success-subtle text-success-emphasis me-2">{t('platform.launchTitle')}</span>
        {t('platform.launchLine', { taken: status.taken, places: status.places, left: status.left })}
      </p>
      {status.businesses.length > 0 && (
        <details>
          <summary>{t('platform.launchWho')}</summary>
          <ul className="mb-0 mt-1">
            {status.businesses.map((b) => (
              <li key={b.id}>
                {t(b.running ? 'platform.launchUntil' : 'platform.launchEnded', { name: b.name, date: formatDate(b.until) })}{' · '}
                {t(b.paid ? 'platform.launchPaid' : 'platform.launchNotPaid')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
