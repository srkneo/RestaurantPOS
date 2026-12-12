import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import BillReceipt from './BillReceipt';
import '../components/GuestOrderPage.css';
import './print.css';

// Customer bill opened from the WhatsApp receipt link (/bill/<token>): shows the printed bill without signing in.
export default function PublicBillPage() {
  const t = useT();
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | notfound | error

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const res = await fetch(`/api/public/bill/${encodeURIComponent(token ?? '')}`);
      if (res.status === 404) { setStatus('notfound'); return; }
      if (!res.ok) { setStatus('error'); return; }
      setData(await res.json());
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  if (status === 'loading') return <StateMessage kind="loading" />;
  if (status === 'error') return <StateMessage kind="error" onRetry={load} />;
  if (status === 'notfound') {
    return <main className="guest"><p className="guest-note" role="status">{t('publicBill.notFound')}</p></main>;
  }

  const feedbackQrUrl = data.feedbackToken
    ? `/api/public/bill/${encodeURIComponent(token ?? '')}/feedback-qr.svg?origin=${encodeURIComponent(window.location.origin)}`
    : null;

  return (
    <>
      <div className="print-toolbar">
        <button type="button" className="btn btn-primary px-4" onClick={() => window.print()}>{t('print.print')}</button>
        {data.feedbackToken && (
          <Link className="btn btn-outline-primary px-4" to={`/feedback/${data.feedbackToken}`}>{t('publicBill.rateUs')}</Link>
        )}
      </div>
      <BillReceipt
        bill={data.bill}
        lang={data.printLanguage}
        width={data.paperWidth}
        duplicate={false}
        qrUrl={data.upiQrUrl}
        reviewQrUrl={data.reviewQrUrl}
        feedbackQrUrl={feedbackQrUrl}
        bigToken={data.tokensReady}
        logoUrl={data.logoUrl ?? null}
      />
    </>
  );
}
