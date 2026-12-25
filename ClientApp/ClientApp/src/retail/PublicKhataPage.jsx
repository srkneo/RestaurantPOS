import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import { formatMoney, parseServerDate } from '../ui/format';
import '../components/GuestOrderPage.css';

const KINDS = ['bill', 'payment', 'return'];

// KHR1 (owner, 23 Dec 2026): what a customer sees behind the link in a reminder (/bill/khata/<token>), without signing in: the own khata as it
// is now, and pay by UPI. The shop writes the payment into the khata when the money is there.
export default function PublicKhataPage() {
  const t = useT();
  const { token } = useParams();
  const url = `/api/public/khata/${encodeURIComponent(token ?? '')}`;
  const [khata, setKhata] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | notfound | error

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const res = await fetch(url);
      if (!res.ok) {
        setStatus(res.status === 404 ? 'notfound' : 'error');
        return;
      }
      setKhata(await res.json());
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  if (status === 'loading') return <StateMessage kind="loading" />;
  if (status === 'error') return <StateMessage kind="error" onRetry={load} />;
  if (status === 'notfound') return <main className="guest"><p className="guest-note" role="status">{t('publicKhata.notFound')}</p></main>;
  const owes = khata.balance > 0;
  return (
    <main className="guest d-flex flex-column gap-3">
      <header>
        <h1 className="h4 mb-1">{khata.shop}</h1>
        {khata.phone && <a href={`tel:${khata.phone}`}>{khata.phone}</a>}
      </header>
      <section className="pos-card p-3 text-center">
        <p className="mb-1">{t(owes ? 'publicKhata.owes' : 'publicKhata.clear', { name: khata.name })}</p>
        {owes && <p className="display-6 fw-bold mb-0" data-testid="public-khata-owes">{formatMoney(khata.balance)}</p>}
        {khata.upiLink && (
          <>
            <a className="btn btn-primary btn-lg px-4 mt-3" href={khata.upiLink}>{t('publicKhata.pay')}</a>
            <img className="d-block mx-auto mt-3" src={`${url}/upi-qr.svg`} width="180" height="180" alt={t('publicKhata.qr', { amount: formatMoney(khata.balance) })} />
            <p className="small text-body-secondary mb-0 mt-2">{t('publicKhata.after')}</p>
          </>
        )}
      </section>
      {khata.lines.length > 0 && (
        <section className="pos-card p-3">
          <h2 className="h6">{t('publicKhata.last')}</h2>
          <table className="table table-sm align-middle mb-0">
            <tbody>
              {khata.lines.map((line, n) => (
                <tr key={`${line.at}-${n}`}>
                  <td className="text-nowrap">{parseServerDate(line.at)?.toLocaleDateString('en-IN', { dateStyle: 'medium' })}</td>
                  <td>{t(`publicKhata.${KINDS.includes(line.kind) ? line.kind : 'payment'}`, { number: line.saleNumber ?? '' })}</td>
                  <td className="text-end">{line.kind === 'bill' || line.amount < 0 ? '+' : '-'}{formatMoney(Math.abs(line.amount))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </main>
  );
}
