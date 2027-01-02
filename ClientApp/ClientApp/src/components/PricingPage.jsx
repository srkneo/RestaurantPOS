import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LanguageSwitch, useT } from '../i18n/I18nContext';
import LaunchOfferNote from './LaunchOfferNote';

const FEATURES = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10'];
// SUB1: two price tiers; the prices come from the server (Pricing:Full:* and Pricing:Shop:*).
const TIERS = [
  { key: 'full', title: 'pricing.fullTitle', who: 'pricing.fullFor' },
  { key: 'shop', title: 'pricing.shopTitle', who: 'pricing.shopFor' },
];
const rupees = (value) => '₹' + Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const getJson = (url) => fetch(url).then((res) => (res.ok ? res.json() : null)).catch(() => null);

// Public price list for the cloud version. Prices come from the server (two tiers, SUB1) and the
// WhatsApp and phone buttons from the support details the platform owner keeps on /platform.
export default function PricingPage() {
  const t = useT();
  const [plans, setPlans] = useState(null);
  const [about, setAbout] = useState(null);

  useEffect(() => {
    let alive = true;
    getJson('/api/signup/plans').then((data) => { if (alive) setPlans(data); });
    getJson('/api/about').then((data) => { if (alive) setAbout(data); });
    return () => { alive = false; };
  }, []);

  const digits = (about?.whatsApp || '').replace(/\D/g, '');
  const whatsApp = digits.length === 10 ? `91${digits}` : digits;

  return (
    <main className="container py-4">
      <div className="col-lg-9 mx-auto">
        <div className="d-flex justify-content-between align-items-center gap-2 mb-3">
          <span className="pos-brand">{t('app.name')}</span>
          <LanguageSwitch />
        </div>
        <h1>{t('pricing.title')}</h1>
        {plans && <p className="lead">{t('pricing.trial', { days: plans.trialDays })}</p>}
        <LaunchOfferNote launch={plans?.launch} />
        {plans?.tiers?.length > 0 && (
          <div className="row g-3 mb-3">
            {TIERS.map(({ key, title, who }) => {
              const tier = plans.tiers.find((x) => x.key === key);
              if (!tier) return null;
              const saving = tier.monthly * 12 - tier.yearly;
              return (
                <div className="col-md-6" key={key}>
                  <section className={key === 'full' ? 'card h-100 border-success' : 'card h-100'} aria-labelledby={`tier-${key}`}>
                    <div className="card-body">
                      <h2 className="h5" id={`tier-${key}`}>{t(title)}</h2>
                      <p className="text-muted small">{t(who)}</p>
                      <p className="fs-3 fw-bold mb-0">{t('pricing.perMonth', { price: rupees(tier.monthly) })}</p>
                      <p className="mb-1">{t('pricing.orYear', { price: rupees(tier.yearly) })}</p>
                      {saving > 0 && <p className="text-success mb-0">{t('pricing.saving', { amount: rupees(saving) })}</p>}
                    </div>
                  </section>
                </div>
              );
            })}
          </div>
        )}
        <p className="text-muted">{t('pricing.payBy')}</p>
        <h2 className="h5">{t('pricing.includes')}</h2>
        <ul>
          {FEATURES.map((f) => <li key={f}>{t(`pricing.${f}`)}</li>)}
        </ul>
        <div className="d-flex flex-wrap gap-2 my-3">
          {plans?.signupOpen && <Link to="/signup" className="btn btn-primary btn-lg">{t('pricing.start')}</Link>}
          {whatsApp && (
            <a className="btn btn-success btn-lg" target="_blank" rel="noreferrer"
              href={`https://wa.me/${whatsApp}?text=${encodeURIComponent(t('pricing.demoText'))}`}>{t('pricing.demo')}</a>
          )}
          {about?.phone && (
            <a className="btn btn-outline-secondary btn-lg" href={`tel:${about.phone.replace(/[^\d+]/g, '')}`}>{t('pricing.call', { phone: about.phone })}</a>
          )}
        </div>
        {/* PRICE2 (owner, 24 Dec 2026): the shop PC version costs the yearly price of the tier, plus the setup once. */}
        {plans?.tiers?.length > 0 && plans.shopPcSetup != null ? (
          <section className="card mb-3" aria-labelledby="price-shop-pc" data-testid="price-shop-pc">
            <div className="card-body">
              <h2 className="h5" id="price-shop-pc">{t('pricing.shopPcTitle')}</h2>
              <p>{t('pricing.shopPcText')}</p>
              <ul className="mb-2">
                {TIERS.map(({ key, title }) => {
                  const tier = plans.tiers.find((x) => x.key === key);
                  return tier ? <li key={key}>{t(title)}: <strong>{t('pricing.perYear', { price: rupees(tier.yearly) })}</strong></li> : null;
                })}
                {plans.shopPcSetup > 0 && <li>{t('pricing.shopPcSetup', { price: rupees(plans.shopPcSetup) })}</li>}
              </ul>
              <p className="text-muted small mb-2">{t('pricing.shopPcNote')}</p>
              <Link className="btn btn-outline-success" to="/download">{t('download.install')}</Link>
            </div>
          </section>
        ) : <p>{t('pricing.shopPc')}</p>}
        <p className="d-flex flex-wrap gap-3">
          <Link to="/login">{t('pricing.signIn')}</Link>
          <Link to="/terms">{t('legal.terms')}</Link>
          <Link to="/privacy">{t('legal.privacy')}</Link>
        </p>
      </div>
    </main>
  );
}
