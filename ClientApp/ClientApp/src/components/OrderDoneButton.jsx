import { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';

// DONE1 (Mahesh, 18 Dec 2026): a paid order can be finished from the bill window, printed or not:
// Customer left on a dine-in table (the table is free again) or Order handed over for takeaway, delivery and counter.
export default function OrderDoneButton({ orderId, onDone }) {
  const t = useT();
  const { showToast } = useToast();
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/orders/${orderId}`)
      .then((res) => (res?.ok ? res.json() : null))
      .then((data) => { if (live) setOrder(data); })
      .catch(() => { if (live) setOrder(null); });
    return () => { live = false; };
  }, [orderId]);

  if (!order) return null;
  const dineIn = order.tableId != null;
  if (!dineIn && order.status === 'Completed') return null;

  const finish = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/done`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        showToast(t(dineIn ? 'done.tableFree' : 'done.handedOver'));
        onDone?.();
      } else {
        showToast(data.message || t('common.error'), 'error');
      }
    } catch {
      showToast(t('common.error'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={finish}>
        {t(dineIn ? 'done.customerLeft' : 'done.handOver')}
      </button>
      {/* WORDS1: the question every restaurant asks in the first week. */}
      {dineIn && <p className="pos-hint mb-0">{t('done.stillHere')}</p>}
    </>
  );
}
