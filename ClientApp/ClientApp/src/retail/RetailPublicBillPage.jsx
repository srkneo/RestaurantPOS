import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import RetailReceipt from './RetailReceipt';
import '../components/GuestOrderPage.css';
import '../print/print.css';

function print() {
  document.body.classList.add('retail-printing');
  try {
    window.print();
  } finally {
    document.body.classList.remove('retail-printing');
  }
}

// EBILL1 (owner, 23 Dec 2026): the grocery bill a customer opens from the WhatsApp or SMS message (/bill/shop/<token>), without signing in.
export default function RetailPublicBillPage() {
  const t = useT();
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | notfound | error

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const res = await fetch(`/api/public/retail-bill/${encodeURIComponent(token ?? '')}`);
      if (!res.ok) {
        setStatus(res.status === 404 ? 'notfound' : 'error');
        return;
      }
      setData(await res.json());
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  if (status === 'loading') return <StateMessage kind="loading" />;
  if (status === 'error') return <StateMessage kind="error" onRetry={load} />;
  if (status === 'notfound') return <main className="guest"><p className="guest-note" role="status">{t('publicBill.notFound')}</p></main>;
  return (
    <main className="d-flex flex-column align-items-center gap-3 p-3">
      <button type="button" className="btn btn-primary px-4" onClick={print}>{t('print.print')}</button>
      <RetailReceipt bill={data.receipt} store={data.store} />
    </main>
  );
}
