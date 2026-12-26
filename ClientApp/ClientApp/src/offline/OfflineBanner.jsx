import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { listOffline, syncOffline, retryOffline, removeOffline, CHANGED_EVENT } from './orderQueue';
import { ASK_EVENT, checkServer, useServerAway } from './serverReach';
import { loadAbout } from '../about/about';

export default function OfflineBanner() {
  const t = useT();
  const { showToast } = useToast();
  const [entries, setEntries] = useState([]);
  // SHOPOFF1: the POS itself is asked, not the browser. On a shop PC the server is that PC, also without internet.
  const away = useServerAway();
  const [shopPc, setShopPc] = useState(false);

  const refresh = useCallback(async () => {
    setEntries(await listOffline());
  }, []);

  const send = useCallback(async () => {
    const result = await syncOffline();
    result.sent.forEach((s) => showToast(t('offline.sent', { token: s.tokenNumber })));
    if (result.refused.length > 0) {
      showToast(t('offline.refusedToast'), 'error');
    }
    await refresh();
  }, [refresh, showToast, t]);

  useEffect(() => {
    refresh();
    send();

    const check = () => { void checkServer(); };
    const goOnline = () => {
      check();
      send();
    };
    if (!navigator.onLine) check();

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', check);
    window.addEventListener(ASK_EVENT, check);
    window.addEventListener(CHANGED_EVENT, refresh);

    const timer = setInterval(send, 30000);

    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', check);
      window.removeEventListener(ASK_EVENT, check);
      window.removeEventListener(CHANGED_EVENT, refresh);
      clearInterval(timer);
    };
  }, [refresh, send]);

  const waiting = entries.filter((e) => e.status === 'waiting');
  const hasWaiting = waiting.length > 0;

  // An order is kept back: is the POS away, or was it only a moment? While it is away, look every 5 seconds.
  useEffect(() => { if (hasWaiting) void checkServer(); }, [hasWaiting]);
  useEffect(() => {
    if (!away) return undefined;
    void loadAbout().then((about) => { if (about) setShopPc(about.shopPc === true); });
    const timer = setInterval(async () => { if (await checkServer()) send(); }, 5000);
    return () => clearInterval(timer);
  }, [away, send]);

  const refused = entries.filter((e) => e.status === 'refused');

  if (!away && entries.length === 0) {
    return null;
  }

  return (
    <div className="alert alert-warning rounded-0 mb-0 py-2 d-flex flex-column gap-1" role="status">
      {away && <div><strong>{t('offline.noInternet')}</strong> {t(shopPc ? 'offline.shopPcAway' : 'offline.kept')}</div>}
      {hasWaiting && (
        <div className="d-flex align-items-center gap-2">
          <span>{t('offline.waiting', { count: waiting.length })}</span>
          <button type="button" className="btn btn-sm btn-outline-dark" onClick={send}>
            {t('offline.sendNow')}
          </button>
        </div>
      )}
      {refused.map((e) => (
        <div key={e.clientOrderId} className="d-flex flex-wrap align-items-center gap-2">
          <span>
            {t('offline.refused')} {e.body.customerName || (e.body.table ? `#${e.body.table}` : '')} – {e.error}
          </span>
          <button type="button" className="btn btn-sm btn-outline-dark" onClick={async () => { await retryOffline(e.clientOrderId); await send(); }}>
            {t('offline.retry')}
          </button>
          <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => removeOffline(e.clientOrderId)}>
            {t('offline.remove')}
          </button>
        </div>
      ))}
    </div>
  );
}
