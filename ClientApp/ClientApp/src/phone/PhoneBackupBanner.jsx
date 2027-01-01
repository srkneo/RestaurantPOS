import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { backupWarning, fileInfo, hasFiles } from './files';
import { usePhoneWords } from './words';
import { licenceWords } from './licenceWords';
import { useI18n } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';

// OFFA4: the line on top of every page of the offline app: the shop was moved, or a lost phone would lose bills. "Later" is quiet for a day.
const KEY = 'phone-backup-later';
const until = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };

export default function PhoneBackupBanner({ owner = true }) {
  const w = usePhoneWords();
  const { lang, t } = useI18n();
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

  // OFFA20c: a guest gave 1 or 2 stars, as on the POS page of an online shop.
  useEffect(() => {
    const say = ({ detail }) => showToast(t('feedback.lowRating', detail));
    window.addEventListener('phone-rating', say);
    return () => window.removeEventListener('phone-rating', say);
  }, [showToast, t]);

  // OFFA9: the licence ends soon or has ended. When new orders stop, everybody sees it.
  const [paid, setPaid] = useState(null);
  useEffect(() => {
    let alive = true;
    const look = () => fetch('/api/phone/licence').then((res) => (res.ok ? res.json() : null)).then((now) => { if (alive) setPaid(now); }).catch(() => {});
    look();
    window.addEventListener('phone-licence', look);
    return () => { alive = false; window.removeEventListener('phone-licence', look); };
  }, [pathname]);
  const licence = paid?.state && pathname !== '/phone/licence' && !['trial', 'active'].includes(paid.state) && (owner || paid.locked) ? (
    <div className={`alert ${paid.locked ? 'alert-danger' : 'alert-warning'} rounded-0 mb-0 py-2 d-flex flex-wrap align-items-center gap-2`} role={paid.locked ? 'alert' : 'status'}>
      <span>{licenceWords(w, lang, paid)}</span>
      {owner && <Link to="/phone/licence" className="btn btn-sm btn-outline-dark">{w('payGo')}</Link>}
    </div>
  ) : null;

  // The staff see only what stops them: the shop was moved. The backup is the owner's (OFFA17).
  if (!needs || !hasFiles() || pathname === '/phone/data' || (!owner && !needs.moved)) return licence;
  if (!needs.moved && (!needs.warning || (needs.warning.canWait && quiet > needs.at))) return licence;
  const later = () => {
    const next = Date.now() + 86400000;
    try { localStorage.setItem(KEY, String(next)); } catch { /* quiet until the app opens again */ }
    setQuiet(next);
  };
  return (
    <>
    {licence}
    <div className="alert alert-warning rounded-0 mb-0 py-2 d-flex flex-wrap align-items-center gap-2" role="status">
      <span>{needs.moved ? w('moved') : w(needs.warning.word, { days: needs.warning.days })}</span>
      {owner && <Link to="/phone/data" className="btn btn-sm btn-outline-dark">{w('warnGo')}</Link>}
      {!needs.moved && needs.warning.canWait && <button type="button" className="btn btn-sm btn-outline-dark" onClick={later}>{w('later')}</button>}
    </div>
    </>
  );
}
