import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { loadAbout, loadWindowsApp, versionText, whatsAppLink } from '../about/about';
import { LanguageSwitch, useT } from '../i18n/I18nContext';
import RemoteHelpCard from '../licence/RemoteHelpCard';
import StateMessage from '../ui/StateMessage';

const NAMES = { restaurant: 'AllInOne POS Restaurant', grocery: 'AllInOne POS Grocery' };
const STEPS = ['s1', 's2', 's3', 's4', 's5', 's6'];
const rupees = (value) => '₹' + Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const onWindows = () => /Windows NT/.test(navigator.userAgent);

// SELF1 (owner, 25 Dec 2026): a visitor installs the shop PC version by himself: choose the kind of business, download, Next, Next,
// Finish, and the free trial starts with a mobile number. Below it the small Windows app for the web version.
export default function DownloadPage() {
  const t = useT();
  const [edition, setEdition] = useState('restaurant');
  const [app, setApp] = useState(undefined);
  const [tiers, setTiers] = useState(null);
  const [chat, setChat] = useState(null);

  useEffect(() => {
    let alive = true;
    loadWindowsApp().then((found) => { if (alive) setApp(found); });
    fetch('/api/signup/plans').then((res) => (res.ok ? res.json() : null)).then((data) => { if (alive) setTiers(data?.tiers ?? null); }).catch(() => {});
    Promise.resolve(loadAbout()).then((about) => { if (alive) setChat(whatsAppLink(about?.whatsApp || about?.phone)); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const of = (shop) => app?.installers.find((i) => i.edition === edition && i.shop === shop);
  const shopPc = of(true);
  const small = of(false);
  const size = (i) => `${Math.max(1, Math.round(i.size / 1048576))} MB`;
  const yearly = (key) => tiers?.find((x) => x.key === key)?.yearly;

  return (
    <main className="container py-4">
      <div className="col-lg-9 mx-auto d-flex flex-column gap-3">
        <div className="d-flex justify-content-between align-items-center gap-2">
          <Link to="/" className="pos-brand text-decoration-none">{t('app.name')}</Link>
          <LanguageSwitch />
        </div>
        <div>
          <h1>{t('download.title')}</h1>
          <p className="lead mb-0">{t('download.lead')}</p>
        </div>
        <div>
          <div className="form-label" id="download-kind">{t('download.kind')}</div>
          <div className="d-flex flex-wrap gap-2" role="group" aria-labelledby="download-kind">
            {Object.keys(NAMES).map((key) => (
              <button key={key} type="button" aria-pressed={edition === key} className={`btn btn-lg ${edition === key ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => setEdition(key)}>{t(`download.${key}`)}</button>
            ))}
          </div>
        </div>

        {app === undefined && <StateMessage kind="loading" />}
        {app !== undefined && !shopPc && (
          <section className="pos-card p-3 p-md-4" data-testid="download-soon">
            <p className="mb-2">{t('download.soon')}</p>
            <div className="d-flex flex-wrap gap-2">
              <Link className="btn btn-primary" to="/signup">{t('download.web')}</Link>
              {chat && <a className="btn btn-success" href={chat} target="_blank" rel="noopener noreferrer">{t('about.whatsApp')}</a>}
            </div>
          </section>
        )}
        {shopPc && (
          <section className="pos-card p-3 p-md-4 border-success d-flex flex-column gap-3" aria-labelledby="download-shop">
            <h2 className="h4 mb-0" id="download-shop">{NAMES[edition]} Shop PC <small className="text-body-secondary fw-normal">{versionText(app.version)}</small></h2>
            <p className="mb-0">{t('download.shopText')}</p>
            {!onWindows() && <p className="alert alert-warning mb-0">{t('download.notWindows', { address: `${window.location.host}/download` })}</p>}
            <div><a className="btn btn-success btn-lg px-4" href={shopPc.url} download>{t('download.button', { size: size(shopPc) })}</a></div>
            <p className="text-body-secondary mb-0">{t('download.needs')}</p>
            <div>
              <h3 className="h5">{t('download.steps')}</h3>
              <ol className="mb-0 d-flex flex-column gap-1">{STEPS.map((s) => <li key={s}>{t(`download.${s}`)}</li>)}</ol>
            </div>
            <p className="mb-0">{t('download.trial')} {yearly('full') != null && t('download.price', { full: rupees(yearly('full')), shop: rupees(yearly('shop')) })}</p>
            <p className="mb-0"><a href="/api/public/guide/17-windows-shop-pc">{t('guide.link')}</a></p>
          </section>
        )}
        <RemoteHelpCard />
        {small && (
          <section className="pos-card p-3 p-md-4 d-flex flex-column gap-2" aria-labelledby="download-small">
            <h2 className="h5 mb-0" id="download-small">{t('download.smallTitle')}</h2>
            <p className="mb-0">{t('download.smallText')}</p>
            <div><a className="btn btn-outline-secondary" href={small.url} download>{NAMES[edition]} ({size(small)})</a></div>
          </section>
        )}
        <p className="d-flex flex-wrap gap-3 mb-0">
          <Link to="/">{t('download.home')}</Link>
          <Link to="/pricing">{t('download.prices')}</Link>
          <Link to="/terms">{t('legal.terms')}</Link>
          <Link to="/privacy">{t('legal.privacy')}</Link>
        </p>
      </div>
    </main>
  );
}
