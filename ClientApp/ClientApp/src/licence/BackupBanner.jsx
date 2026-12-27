import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';

// BKLATER1 (owner, 26 Dec 2026): "Later" puts the bar away on this till: a week when there never was a copy (a new shop without a USB disk),
// a day when copies were made and have stopped, because then something is broken. Admin > Licence always shows the state.
const KEY = 'pos-backup-later';
const DAY = 24 * 60 * 60 * 1000;
const hiddenUntil = () => {
  try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; }
};

// For the owner of a shop PC: a bar when the last backup, or the last copy to the USB disk or NAS, is a day later than chosen (2 days, when a backup is made every day).
export default function BackupBanner() {
  const t = useT();
  const [status, setStatus] = useState(null);
  const [until, setUntil] = useState(hiddenUntil);
  const [now, setNow] = useState(Date.now);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/licence/backups');
      if (res.ok) setStatus(await res.json());
      setNow(Date.now());
    } catch {
      // Offline or restarting: keep the last answer.
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 1800000);
    window.addEventListener('backups-changed', load);
    return () => {
      clearInterval(timer);
      window.removeEventListener('backups-changed', load);
    };
  }, [load]);

  if (!status?.available || !status.warning || now < until) return null;
  const never = !status.lastCopiedAt;
  const later = () => {
    const next = Date.now() + (never ? 7 : 1) * DAY;
    try { localStorage.setItem(KEY, String(next)); } catch { /* put away until the page is opened again */ }
    setNow(Date.now());
    setUntil(next);
  };
  return (
    <div className="alert alert-warning rounded-0 mb-0 py-2 d-flex flex-wrap align-items-center gap-2" role="status">
      <strong>{t('backup.bannerTitle')}</strong>
      <span>{t(never ? 'backup.bannerNever' : status.result === 'no-disk' ? 'backup.bannerNoDisk' : 'backup.bannerOld', { days: (status.everyDays ?? 1) + 1 })}</span>
      <Link to="/admin/licence" className="btn btn-sm btn-outline-dark">{t('backup.bannerAction')}</Link>
      <button type="button" className="btn btn-sm btn-outline-dark" onClick={later}>{t('backup.bannerLater')}</button>
    </div>
  );
}
