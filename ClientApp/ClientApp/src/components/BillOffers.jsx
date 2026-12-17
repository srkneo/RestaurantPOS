import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { formatMoney } from '../ui/format';

// CPN1b2 (Mahesh, 13 Dec 2026): a coupon code or the guest's customer group discount in the bill window.
// A bill has one discount, so while either is on the cashier's own discount is hidden. The server checks again when
// the bill is made (after buy one get one), so the figure shown here can be a little higher than the bill's.
// coupon: { code, discount } from /api/offers/coupon-check; group: { groupId, name, discountPercent } or null.
export default function BillOffers({ orderId, showCoupon, coupon, onCoupon, group, groupOn, onGroupOn }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const apply = async () => {
    const typed = code.trim();
    if (!typed) { setError(t('coupon.enter')); return; }
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/offers/coupon-check?orderId=${encodeURIComponent(orderId)}&code=${encodeURIComponent(typed)}`);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.code) {
        onCoupon(data);
        setCode('');
      } else {
        setError(data?.message || t('common.error'));
      }
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const groupActive = !!group && groupOn && !coupon;
  if (!showCoupon && !group) return null;

  return (
    <div className="d-flex flex-column gap-2" data-testid="bill-offers">
      {group && !coupon && (groupActive ? (
        <div className="d-flex align-items-center gap-2" data-testid="group-chip">
          <span className="badge text-bg-success fs-6 fw-normal">
            <i className="fa-solid fa-user-group me-1" aria-hidden="true" />
            {t('offerGroup.chip', { name: group.name, percent: Number(group.discountPercent) })}
          </span>
          <button type="button" className="btn btn-sm btn-outline-secondary" aria-label={t('offerGroup.remove')} onClick={() => onGroupOn(false)}>
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-outline-success align-self-start" data-testid="group-give" onClick={() => onGroupOn(true)}>
          <i className="fa-solid fa-user-group me-1" aria-hidden="true" />
          {t('offerGroup.give', { name: group.name, percent: Number(group.discountPercent) })}
        </button>
      ))}

      {showCoupon && !groupActive && (coupon ? (
        <div className="d-flex align-items-center gap-2" data-testid="coupon-chip">
          <span className="badge text-bg-success fs-6 fw-normal">
            <i className="fa-solid fa-ticket me-1" aria-hidden="true" />
            {t('coupon.applied', { code: coupon.code, amount: formatMoney(coupon.discount) })}
          </span>
          <button type="button" className="btn btn-sm btn-outline-secondary" aria-label={t('coupon.clear')} onClick={() => onCoupon(null)}>
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div>
          <label htmlFor="bill-coupon" className="form-label">{t('coupon.label')}</label>
          <div className="input-group">
            <input id="bill-coupon" className="form-control text-uppercase" maxLength={20} autoComplete="off" value={code}
              onChange={(e) => { setCode(e.target.value); setError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } }} />
            <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={apply}>{t('coupon.apply')}</button>
          </div>
          {error && <div className="invalid-feedback d-block" role="alert">{error}</div>}
        </div>
      ))}
    </div>
  );
}
