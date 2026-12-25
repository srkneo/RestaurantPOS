import React from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import PaymentFix from '../ui/PaymentFix';
import { formatMoney } from '../ui/format';

// PAYFIX1 (owner, 24 Dec 2026): how a paid grocery bill was paid, with a button to put Cash or UPI right.
export default function RetailPaymentFix({ bill, onChanged }) {
  const t = useT();
  const { showToast } = useToast();
  const cash = Number(bill.cash ?? 0) - Number(bill.change ?? 0);
  const upi = Number(bill.upi ?? 0);
  if (!bill.id) return null;
  const save = (to) => async (pin) => {
    const res = await fetch(`/api/retail/sales/${bill.id}/payment`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(pin ? { 'X-Manager-Pin': pin } : {}) }, body: JSON.stringify({ to }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return data?.message || t('common.error');
    onChanged(data);
    showToast(t('payFix.done'));
    return '';
  };
  return (
    <p className="mb-2 d-print-none" data-testid="retail-paid-how">
      {cash > 0 && <span className="me-3">{t('bill.method.Cash')} {formatMoney(cash)}<PaymentFix amount={cash} to="Upi" save={save('upi')} /></span>}
      {upi > 0 && <span>{t('bill.method.Upi')} {formatMoney(upi)}<PaymentFix amount={upi} to="Cash" save={save('cash')} /></span>}
    </p>
  );
}
