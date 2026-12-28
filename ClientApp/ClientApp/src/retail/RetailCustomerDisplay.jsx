import React, { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import { openDisplayChannel, quantityText, upiQrUrl } from './customerDisplay';
import './retail.css';

const THANKS_SECONDS = 20;

// P6-03b (Mahesh, 15 Dec 2026): the screen that faces the customer at the grocery counter. It follows the counter in the
// other window of this computer: items as they are scanned, the total and the saving on MRP, a UPI QR for the amount paid
// by UPI, and a thank-you with the change. Own layout and colours: large dark text on a light warm background.
export default function RetailCustomerDisplay() {
  const t = useT();
  const [view, setView] = useState(null);
  const [shop, setShop] = useState('');
  const [noChannel] = useState(() => typeof BroadcastChannel === 'undefined');
  const [full, setFull] = useState(() => !!document.fullscreenElement);
  const listRef = useRef(null);

  // FULLSCR1: the same button goes in and out; Esc goes out too.
  useEffect(() => {
    const change = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  const toggleFull = () => (full ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.())?.catch(() => {});

  useEffect(() => {
    fetch('/api/retail/store')
      .then((res) => (res.ok ? res.json() : null))
      .then((store) => setShop(store?.shopName || store?.outletName || ''))
      .catch(() => {});
    const channel = openDisplayChannel((message) => {
      if (message && typeof message.type === 'string' && message.type !== 'hello') setView(message);
    });
    if (!channel) return undefined;
    channel.send({ type: 'hello' });
    return () => channel.close();
  }, []);

  // After a paid bill the thank-you stays a little, then the screen waits for the next customer.
  useEffect(() => {
    if (view?.type !== 'paid') return undefined;
    const timer = setTimeout(() => setView((current) => (current === view ? { type: 'idle', shop: view.shop } : current)), THANKS_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [view]);

  useEffect(() => {
    if (view?.type === 'bill' && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [view]);

  const name = view?.shop || shop;
  const kind = view?.type ?? 'idle';

  return (
    <main className="retail-display" data-testid="retail-display" data-state={kind}>
      <header className="retail-display-head">
        <span className="retail-display-shop">{name}</span>
        <button type="button" className="btn btn-sm btn-outline-dark retail-display-full" onClick={toggleFull}>
          {t(full ? 'retail.display.leaveFull' : 'retail.display.fullScreen')}
        </button>
      </header>

      {noChannel && <p className="retail-display-note" role="alert">{t('retail.display.noChannel')}</p>}

      {kind === 'idle' && (
        <section className="retail-display-welcome">
          <h1>{t('retail.display.welcome')}</h1>
          <p>{t('retail.display.waiting')}</p>
        </section>
      )}

      {kind === 'bill' && (
        <section className="retail-display-bill" aria-label={t('retail.display.items')}>
          <ol className="retail-display-lines" ref={listRef}>
            {view.lines.map((line, n) => (
              <li key={`${line.id}-${n}`} className={n === view.lines.length - 1 ? 'retail-display-latest' : undefined} data-testid={`retail-display-line-${line.id}`}>
                <span className="retail-display-name">
                  {line.name}
                  {line.localName && <small>{line.localName}</small>}
                </span>
                <span className="retail-display-qty">{quantityText(line)}</span>
                <span className="retail-display-amount">{formatMoney(line.amount)}</span>
              </li>
            ))}
          </ol>
          <div className="retail-display-sum">
            <div>{t('retail.display.count', { count: view.count })}</div>
            {view.discount > 0 && <div>{t('retail.display.discount', { amount: formatMoney(view.discount) })}</div>}
            <div className="retail-display-total" data-testid="retail-display-total">{formatMoney(view.total)}</div>
            {view.saving > 0 && <div className="retail-display-saving">{t('retail.display.saving', { amount: formatMoney(view.saving) })}</div>}
          </div>
        </section>
      )}

      {kind === 'pay' && (
        <section className="retail-display-pay">
          <h1>{t('retail.display.toPay')}</h1>
          <div className="retail-display-total" data-testid="retail-display-total">{formatMoney(view.total)}</div>
          {view.upi > 0 && (
            <figure className="retail-display-qr">
              <img src={upiQrUrl(view.upi)} alt={t('retail.display.qrAlt', { amount: formatMoney(view.upi) })} width="280" height="280" />
              <figcaption>
                {t('retail.display.scan', { amount: formatMoney(view.upi) })}
                <small>{t('retail.display.checkName')}</small>
              </figcaption>
            </figure>
          )}
        </section>
      )}

      {kind === 'paid' && (
        <section className="retail-display-thanks">
          <h1>{t('retail.display.thanks')}</h1>
          <p data-testid="retail-display-paid">{t('retail.display.paid', { amount: formatMoney(view.total), number: view.billNo })}</p>
          {view.change > 0 && <p className="retail-display-change" data-testid="retail-display-change">{t('retail.display.change', { amount: formatMoney(view.change) })}</p>}
          {view.saving > 0 && <p className="retail-display-saving">{t('retail.display.saving', { amount: formatMoney(view.saving) })}</p>}
        </section>
      )}
    </main>
  );
}
