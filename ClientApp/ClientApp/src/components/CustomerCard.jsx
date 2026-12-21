import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { useAuth } from '../AuthContext';
import { useCapabilities } from '../CapabilityContext';
import FormDialog from '../ui/FormDialog';
import Icon from '../ui/Icon';
import { formatMoney, parseServerDate } from '../ui/format';
import { lookupMobile, splitReorder } from './reorderCart';

const COUNTER = ['cashier', 'manager', 'admin'];
const shortDate = (value) => parseServerDate(value)?.toLocaleDateString() ?? '';

// CUST1b (billing gaps, spec 28): on the POS, a typed mobile of a loyalty guest shows their name, customer group and a star
// for a favourite guest. History opens their visits, average bill, top dishes and last 30 days' orders; Reorder puts one
// of those orders into the cart at today's prices (onReorder gets only the dishes that can be sold now).
export default function CustomerCard({ phone, onReorder }) {
  const t = useT();
  const { showToast } = useToast();
  const roles = useAuth()?.user?.roles ?? [];
  const { has } = useCapabilities();
  const allowed = has('loyalty') && roles.some((r) => COUNTER.includes(r));
  const offersOn = has('offers');
  const mobile = allowed ? lookupMobile(phone) : null;
  const [guest, setGuest] = useState(null);
  const [groupName, setGroupName] = useState('');
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setGuest(null);
    setGroupName('');
    if (!mobile) return undefined;
    let alive = true;
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/customers/by-phone?phone=${mobile}`).catch(() => null);
      if (!alive || !res || res.status !== 200) return;
      const found = await res.json().catch(() => null);
      if (alive) setGuest(found);
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [mobile]);

  // The group name is shown when the offers feature is on and the groups can be read; otherwise only the guest's name.
  useEffect(() => {
    if (guest?.groupId == null || !offersOn) return undefined;
    let alive = true;
    fetch('/api/offers/groups')
      .then((res) => (res.ok ? res.json() : null))
      .then((groups) => {
        const g = Array.isArray(groups) ? groups.find((x) => x.id === guest.groupId) : null;
        if (alive && g) setGroupName(g.name);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [guest, offersOn]);

  if (!guest) return null;

  const openHistory = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/customers/${guest.id}/history`);
      if (!res.ok) throw new Error('history');
      setHistory(await res.json());
    } catch {
      showToast(t('guestCard.failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const reorder = async (order) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/customers/${guest.id}/reorder?orderId=${order.orderId}`);
      if (!res.ok) throw new Error('reorder');
      const { use, skipped } = splitReorder((await res.json()).lines);
      if (use.length > 0) onReorder(use);
      if (use.length > 0) showToast(t('guestCard.added', { count: use.length }));
      if (skipped > 0) showToast(t('guestCard.skipped', { count: skipped }), 'error');
      setHistory(null);
    } catch {
      showToast(t('guestCard.failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pos-field-guest pos-hint d-flex flex-wrap align-items-center gap-2" role="status" data-testid="guest-card">
      {guest.favourite && <span className="text-warning" title={t('guestCard.favourite')} aria-label={t('guestCard.favourite')}><Icon name="star" /></span>}
      <strong>{guest.name}</strong>
      {groupName && <span className="badge pos-guest-group">{t('guestCard.group', { name: groupName })}</span>}
      <button type="button" className="btn btn-sm btn-outline-secondary pos-guest-history ms-auto" disabled={busy} onClick={openHistory}
        aria-label={t('guestCard.historyOf', { name: guest.name })}>
        <Icon name="receipt" />{t('guestCard.history')}
      </button>

      <FormDialog open={history !== null} size="wide" hideCancel title={history ? t('guestCard.title', { name: guest.name }) : ''}
        submitLabel={t('common.close')} onCancel={() => setHistory(null)} onSubmit={() => setHistory(null)}>
        {history && (
          <>
            <dl className="row mb-3">
              <dt className="col-6">{t('guestCard.visits')}</dt><dd className="col-6 text-end">{history.visits}</dd>
              <dt className="col-6">{t('guestCard.average')}</dt><dd className="col-6 text-end">{formatMoney(history.averageBill)}</dd>
              <dt className="col-6">{t('guestCard.since')}</dt><dd className="col-6 text-end">{shortDate(history.customerSince)}</dd>
            </dl>
            {history.topDishes.length > 0 && (
              <>
                <h3 className="h6">{t('guestCard.topDishes')}</h3>
                <ul className="mb-3">
                  {history.topDishes.map((d) => <li key={d.menuItemId}>{t('guestCard.dish', { count: d.quantity, name: d.name })}</li>)}
                </ul>
              </>
            )}
            <h3 className="h6">{t('guestCard.recent')}</h3>
            {history.recentOrders.length === 0 && <p className="mb-0">{t('guestCard.none')}</p>}
            {history.recentOrders.length > 0 && (
              <ul className="list-unstyled mb-0">
                {history.recentOrders.map((o) => (
                  <li key={o.billId} className="d-flex flex-wrap align-items-center gap-2 border-bottom py-2">
                    <span className="text-nowrap">{shortDate(o.date)}</span>
                    <span className="flex-grow-1">{o.items.join(', ')}</span>
                    <strong className="text-nowrap">{formatMoney(o.total)}</strong>
                    <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => reorder(o)}
                      aria-label={t('guestCard.reorderOf', { date: shortDate(o.date), total: formatMoney(o.total) })}>
                      <Icon name="rotate-left" />{t('guestCard.reorder')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </FormDialog>
    </div>
  );
}
