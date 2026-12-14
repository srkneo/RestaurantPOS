import React from 'react';
import DialogHeader from '../ui/DialogHeader';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';
import { heldAmount, heldItemCount } from './heldOrders';

// HOLD1: the orders held on this till, newest first, each with Resume and Remove.
export default function HeldOrdersDialog({ open, list, tables = [], onResume, onRemove, onClose }) {
  const t = useT();
  if (!open) return null;
  const who = (held) => {
    if (held.table) {
      const table = tables.find((tb) => String(tb.id) === String(held.table));
      if (table) return table.tableNumber;
    }
    return held.customerName || held.customerPhone || '';
  };
  const time = (held) => new Date(held.heldAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  return (
    <div className="pos-overlay" role="presentation" onClick={onClose}>
      <div className="pos-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="pos-held-title" onClick={(e) => e.stopPropagation()}>
        <DialogHeader id="pos-held-title" title={t('hold.title')} onClose={onClose} />
        {list.length === 0 && <p className="mb-0">{t('hold.empty')}</p>}
        <ul className="list-unstyled mb-0 d-flex flex-column gap-2">
          {[...list].reverse().map((held) => (
            <li key={held.id} className="d-flex align-items-center gap-2 border rounded p-2" data-testid="held-order">
              <div className="flex-grow-1">
                <div className="fw-semibold">{time(held)} · {held.orderType === 'DineIn' ? t('pos.dineIn') : held.orderType === 'Delivery' ? t('pos.delivery') : t('pos.takeaway')} {who(held) && `· ${who(held)}`}</div>
                <div className="small text-body-secondary">{t('hold.items', { count: heldItemCount(held), amount: formatMoney(heldAmount(held)) })}</div>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onResume(held)}>{t('hold.resume')}</button>
              <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => onRemove(held)}>{t('hold.remove')}</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
