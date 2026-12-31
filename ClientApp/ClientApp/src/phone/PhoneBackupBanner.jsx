import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { backupWarning, fileInfo, hasFiles } from './files';
import { usePhoneWords } from './words';
import { useToast } from '../ui/ToastContext';

// OFFA4: the line on top of every page of the offline app: the shop was moved, or a lost phone would lose bills. "Later" is quiet for a day.
const KEY = 'phone-backup-later';
const until = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };

export default function PhoneBackupBanner({ owner = true }) {
  const w = usePhoneWords();
  const { showToast } = useToast();
  const { pathname } = useLocation();
  const [needs, setNeeds] = useState(null);
  const [quiet, setQuiet] = useState(until);
  useEffect(() => {
    let alive = true;
    const look = () => fetch('/api/phone/backup').then((res) => (res.ok ? res.json() : null)).then((now) => { if (alive) setNeeds(now && { ...now, warning: backupWarning(fileInfo(), now), at: Date.now() }); }).catch(() => {});
    look();
    window.addEventListener('phone-files', look);
    return () => { alive = false; window.removeEventListener('phone-files', look); };
  }, [pathname]);

  // OFFA6: why a report file could not be made (install.js).
  useEffect(() => {
    const say = ({ detail }) => showToast(detail || w('failed'), 'error');
    window.addEventListener('phone-says', say);
    return () => window.removeEventListener('phone-says', say);
  }, [showToast, w]);

  // OFFA16b: an advance order came due and is a normal order now.
  useEffect(() => {
    const say = ({ detail }) => showToast(w('advanceDue', { name: detail.name, token: detail.token }));
    window.addEventListener('phone-advance', say);
    return () => window.removeEventListener('phone-advance', say);
  }, [showToast, w]);

  // OFFA12: the kitchen on the second phone marked an order ready.
  useEffect(() => {
    const say = ({ detail }) => { if (detail?.status === 'Ready') showToast(w('kitchenReady', { token: detail.token })); };
    window.addEventListener('phone-kitchen', say);
    return () => window.removeEventListener('phone-kitchen', say);
  }, [showToast, w]);

  // The staff see only what stops them: the shop was moved. The backup is the owner's (OFFA17).
  if (!needs || !hasFiles() || pathname === '/phone/data' || (!owner && !needs.moved)) return null;
  if (!needs.moved && (!needs.warning || (needs.warning.canWait && quiet > needs.at))) return null;
  const later = () => {
    const next = Date.now() + 86400000;
    try { localStorage.setItem(KEY, String(next)); } catch { /* quiet until the app opens again */ }
    setQuiet(next);
  };
  return (
    <div className="alert alert-warning rounded-0 mb-0 py-2 d-flex flex-wrap align-items-center gap-2" role="status">
      <span>{needs.moved ? w('moved') : w(needs.warning.word, { days: needs.warning.days })}</span>
      {owner && <Link to="/phone/data" className="btn btn-sm btn-outline-dark">{w('warnGo')}</Link>}
      {!needs.moved && needs.warning.canWait && <button type="button" className="btn btn-sm btn-outline-dark" onClick={later}>{w('later')}</button>}
    </div>
  );
}
