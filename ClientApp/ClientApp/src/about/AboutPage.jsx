import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { loadAbout, loadAndroidApp, telLink, versionText, whatsAppLink } from './about';
import { LICENCES } from './licences';
import WindowsAppLinks from './WindowsAppLinks';
import '../components/OrderHistory.css';

// Who to call for help, the version, and (on a shop PC) the licence and a short PC code. "Copy details" gives
// the owner one text to paste into WhatsApp when asking for support.
export default function AboutPage() {
  const t = useT();
  const { showToast } = useToast();
  const [about, setAbout] = useState(null);
  const [loadState, setLoadState] = useState('loading');
  // APP1b2: the Android app download, only when the server has one.
  const [androidApp, setAndroidApp] = useState(null);

  const load = useCallback(async () => {
    setLoadState('loading');
    const data = await loadAbout(true);
    if (data) {
      setAbout(data);
      setLoadState('ready');
    } else {
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    let alive = true;
    void loadAndroidApp().then((app) => {
      if (alive) setAndroidApp(app);
    });
    return () => {
      alive = false;
    };
  }, []);

  const rows = about
    ? [
        ['about.company', about.companyName],
        ['about.version', versionText(about.version)],
        ['about.phone', about.phone],
        ['about.whatsAppNumber', about.whatsApp],
        ['about.email', about.email],
        ['about.hours', about.hours],
        ['about.website', about.website],
        ['about.licenceCustomer', about.licenceCustomer],
        ['about.licencePlan', about.licencePlan ? t(`licence.plan.${about.licencePlan}`) : null],
        ['about.deviceCode', about.deviceCode],
      ].filter(([, value]) => value)
    : [];

  const copy = async () => {
    const text = [t('app.name'), ...rows.map(([key, value]) => `${t(key)}: ${value}`)].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast(t('about.copied'));
    } catch {
      showToast(t('about.copyFailed'), 'error');
    }
  };

  const whatsApp = about ? whatsAppLink(about.whatsApp || about.phone) : null;

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('about.title')}</h1>
      </div>
      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'ready' && (
        <div className="d-flex flex-column gap-3" style={{ maxWidth: 640 }}>
          <div className="pos-card p-3 p-md-4">
            <h2 className="h5 mb-1">{t('app.name')}</h2>
            <p className="text-body-secondary mb-3">{t('about.madeBy', { company: about.companyName })}</p>
            <dl className="row mb-0">
              {rows.map(([key, value]) => (
                <React.Fragment key={key}>
                  <dt className="col-sm-5">{t(key)}</dt>
                  <dd className="col-sm-7">{value}</dd>
                </React.Fragment>
              ))}
            </dl>
            {androidApp && (
              <p className="mb-0 mt-3 d-flex flex-wrap align-items-center gap-2">
                <a className="btn btn-outline-success px-4" href={androidApp.url} download>{t('about.androidApp')}</a>
                <span className="text-body-secondary">{versionText(androidApp.version)}</span>
              </p>
            )}
            <WindowsAppLinks />
          </div>
          {!about.phone && !about.email && <p className="text-body-secondary mb-0">{t('about.noContact')}</p>}
          <div className="d-flex flex-wrap gap-2">
            {about.phone && <a className="btn btn-outline-secondary px-4" href={telLink(about.phone)}>{t('about.call')}</a>}
            {whatsApp && <a className="btn btn-success px-4" href={whatsApp} target="_blank" rel="noreferrer">{t('about.whatsApp')}</a>}
            {about.email && <a className="btn btn-outline-secondary px-4" href={`mailto:${about.email}`}>{t('about.sendEmail')}</a>}
            <button type="button" className="btn btn-primary px-4" onClick={copy}>{t('about.copy')}</button>
            {/* FEED1: a problem or an idea, straight to the makers. A plain link: this page also opens without sign-in. */}
            <a className="btn btn-outline-secondary px-4" href="/account/feedback">{t('feed.title')}</a>
          </div>
          <details className="pos-card">
            <summary className="fw-semibold">{t('about.openSource')}</summary>
            <p className="text-body-secondary mt-2 mb-2">{t('about.openSourceHint')}</p>
            <ul className="list-unstyled mb-0">
              {LICENCES.map((l) => (
                <li key={l.name} className="d-flex flex-wrap gap-2 py-1 border-bottom">
                  <a href={l.url} target="_blank" rel="noreferrer" className="text-break">{l.name}</a>
                  <span className="text-body-secondary ms-auto">{l.licence}</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </main>
  );
}
