import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import { formatMoney } from '../ui/format';
import '../components/OrderHistory.css';
import './StaffPage.css';
import FormDialog from '../ui/FormDialog';
import ConfirmDialog from '../ui/ConfirmDialog';

// CPN1b1 (Mahesh, 13 Dec 2026): the owner's coupon codes and customer groups. The server checks every rule;
// this page only sends what was typed and shows the server's message.
const BLANK_COUPON = { code: '', kind: 'Percent', value: '', minBill: '', maxDiscount: '', validFrom: '', validTo: '', maxUses: '', active: true };
const BLANK_GROUP = { name: '', discountPercent: '' };

// '' means "not set" (null); anything that is not a number gives NaN so the form can say so before sending.
export function optionalNumber(text) {
  const raw = String(text ?? '').trim();
  if (raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : Number.NaN;
}

export function couponBody(form) {
  const value = optionalNumber(form.value);
  const body = {
    code: form.code.trim(),
    kind: form.kind,
    value: value ?? 0,
    minBill: optionalNumber(form.minBill),
    maxDiscount: form.kind === 'Percent' ? optionalNumber(form.maxDiscount) : null,
    validFrom: form.validFrom || null,
    validTo: form.validTo || null,
    maxUses: optionalNumber(form.maxUses),
    active: form.active,
  };
  const numbers = [body.value, body.minBill, body.maxDiscount, body.maxUses];
  return numbers.some((n) => Number.isNaN(n)) ? null : body;
}

const couponForm = (c) => ({
  code: c.code, kind: c.kind, value: String(c.value), minBill: c.minBill == null ? '' : String(c.minBill),
  maxDiscount: c.maxDiscount == null ? '' : String(c.maxDiscount), validFrom: c.validFrom ?? '', validTo: c.validTo ?? '',
  maxUses: c.maxUses == null ? '' : String(c.maxUses), active: c.active,
});

export default function OffersPage() {
  const t = useT();
  const { showToast } = useToast();
  const [coupons, setCoupons] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [blocked, setBlocked] = useState('');
  const [couponEdit, setCouponEdit] = useState(null);
  const [couponFormState, setCouponFormState] = useState(BLANK_COUPON);
  const [groupEdit, setGroupEdit] = useState(null);
  const [groupForm, setGroupForm] = useState(BLANK_GROUP);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(async () => {
    try {
      const [couponRes, groupRes] = await Promise.all([fetch('/api/offers/coupons'), fetch('/api/offers/groups')]);
      if (couponRes.status === 403 || groupRes.status === 403) {
        const body = await (couponRes.status === 403 ? couponRes : groupRes).json().catch(() => null);
        setBlocked((body && body.message) || '');
        setLoadState('blocked');
        return;
      }
      if (!couponRes.ok || !groupRes.ok) throw new Error('load');
      setCoupons(await couponRes.json());
      setGroups(await groupRes.json());
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setCouponField = (key) => (e) => setCouponFormState((f) => ({ ...f, [key]: e.target.value }));
  const setGroupField = (key) => (e) => setGroupForm((f) => ({ ...f, [key]: e.target.value }));

  const openCoupon = (c) => {
    setErrors({});
    setCouponEdit(c ?? {});
    setCouponFormState(c ? couponForm(c) : BLANK_COUPON);
  };

  const openGroup = (g) => {
    setErrors({});
    setGroupEdit(g ?? {});
    setGroupForm(g ? { name: g.name, discountPercent: String(g.discountPercent) } : BLANK_GROUP);
  };

  const saveCoupon = async (form, existing, toast = true) => {
    const body = couponBody(form);
    if (!body) { setErrors({ general: t('offers.numbersOnly') }); return false; }
    setBusy(true);
    try {
      const res = await send(existing?.id ? `/api/offers/coupons/${existing.id}` : '/api/offers/coupons', existing?.id ? 'PUT' : 'POST', body);
      if (!res.ok) { setErrors(await readErrors(res)); return false; }
      const saved = await res.json();
      if (toast) showToast(t('offers.saved', { name: saved.code }));
      load();
      return true;
    } catch {
      setErrors({ general: t('pos.networkError') });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submitCoupon = async () => {
    if (await saveCoupon(couponFormState, couponEdit)) setCouponEdit(null);
  };

  // Turning a coupon off keeps it (and its count of uses); a bill can no longer use it until it is turned on again.
  const toggleCoupon = async (c) => {
    setErrors({});
    const done = await saveCoupon({ ...couponForm(c), active: !c.active }, c, false);
    if (done) showToast(t(c.active ? 'offers.turnedOff' : 'offers.turnedOn', { name: c.code }));
    else showToast(t('common.error'), 'error');
  };

  const submitGroup = async () => {
    const percent = optionalNumber(groupForm.discountPercent);
    if (percent === null || Number.isNaN(percent)) { setErrors({ general: t('offers.numbersOnly') }); return; }
    setBusy(true);
    try {
      const res = await send(groupEdit?.id ? `/api/offers/groups/${groupEdit.id}` : '/api/offers/groups', groupEdit?.id ? 'PUT' : 'POST',
        { name: groupForm.name.trim(), discountPercent: percent });
      if (!res.ok) { setErrors(await readErrors(res)); return; }
      const saved = await res.json();
      setGroupEdit(null);
      showToast(t('offers.saved', { name: saved.name }));
      load();
    } catch {
      setErrors({ general: t('pos.networkError') });
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    const group = deleting;
    setDeleting(null);
    const res = await send(`/api/offers/groups/${group.id}`, 'DELETE').catch(() => null);
    if (res?.ok) {
      showToast(t('offers.deleted', { name: group.name }));
      load();
    } else {
      showToast(t('common.error'), 'error');
    }
  };

  const discountText = (c) => (c.kind === 'Percent'
    ? t('offers.percentOff', { value: Number(c.value) }) + (c.maxDiscount != null ? ` ${t('offers.upTo', { amount: formatMoney(c.maxDiscount) })}` : '')
    : t('offers.amountOff', { amount: formatMoney(c.value) }));
  const validText = (c) => (c.validFrom || c.validTo ? `${c.validFrom ?? '…'} – ${c.validTo ?? '…'}` : t('offers.anyDay'));
  const generalError = errors.general !== undefined ? (errors.general || t('common.error')) : null;

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('offers.title')}</h1>
      </div>

      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}

      {loadState === 'ready' && (
        <>
          <section className="mb-4" aria-labelledby="offers-coupons">
            <div className="d-flex align-items-center mb-2">
              <h2 id="offers-coupons" className="h5 mb-0">{t('offers.coupons')}</h2>
              <button type="button" className="btn btn-primary px-3 ms-auto" onClick={() => openCoupon(null)}>{t('offers.addCoupon')}</button>
            </div>
            {coupons.length === 0 && <StateMessage kind="empty" message={t('offers.noCoupons')} />}
            {coupons.length > 0 && (
              <div className="pos-card table-responsive pos-cards-wrap">
                <table className="table align-middle pos-cards-table">
                  <thead>
                    <tr>
                      <th>{t('offers.code')}</th>
                      <th>{t('offers.discount')}</th>
                      <th>{t('offers.valid')}</th>
                      <th>{t('offers.used')}</th>
                      <th>{t('offers.status')}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {coupons.map((c) => (
                      <tr key={c.id} data-testid={`coupon-row-${c.code}`}>
                        <td className="fw-semibold pos-cards-head-cell">{c.code}</td>
                        <td data-label={t('offers.discount')}>{discountText(c)}</td>
                        <td data-label={t('offers.valid')}>{validText(c)}</td>
                        <td data-label={t('offers.used')}>{c.maxUses != null ? t('offers.usedOf', { used: c.usedCount, max: c.maxUses }) : c.usedCount}</td>
                        <td data-label={t('offers.status')}>
                          <span className={`pos-status ${c.active ? 'pos-status-active' : 'pos-status-inactive'}`}>{c.active ? t('offers.on') : t('offers.off')}</span>
                        </td>
                        <td className="pos-cards-actions-cell">
                          <div className="d-flex flex-wrap gap-2 justify-content-end">
                            <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => openCoupon(c)}>{t('offers.edit')}</button>
                            <button type="button" className="btn btn-outline-secondary btn-sm px-3" disabled={busy} onClick={() => toggleCoupon(c)}>
                              {c.active ? t('offers.turnOff') : t('offers.turnOn')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="offers-groups">
            <div className="d-flex align-items-center mb-2">
              <h2 id="offers-groups" className="h5 mb-0">{t('offers.groups')}</h2>
              <button type="button" className="btn btn-primary px-3 ms-auto" onClick={() => openGroup(null)}>{t('offers.addGroup')}</button>
            </div>
            <p className="pos-hint">{t('offers.groupsHint')}</p>
            {groups.length === 0 && <StateMessage kind="empty" message={t('offers.noGroups')} />}
            {groups.length > 0 && (
              <div className="pos-card table-responsive pos-cards-wrap">
                <table className="table align-middle pos-cards-table">
                  <thead>
                    <tr>
                      <th>{t('offers.groupName')}</th>
                      <th>{t('offers.discount')}</th>
                      <th>{t('offers.guests')}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => (
                      <tr key={g.id} data-testid={`group-row-${g.id}`}>
                        <td className="fw-semibold pos-cards-head-cell">{g.name}</td>
                        <td data-label={t('offers.discount')}>{t('offers.percentOff', { value: Number(g.discountPercent) })}</td>
                        <td data-label={t('offers.guests')}>{g.guests}</td>
                        <td className="pos-cards-actions-cell">
                          <div className="d-flex flex-wrap gap-2 justify-content-end">
                            <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => openGroup(g)}>{t('offers.edit')}</button>
                            <button type="button" className="btn btn-outline-danger btn-sm px-3" onClick={() => setDeleting(g)}>{t('offers.delete')}</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <FormDialog open={couponEdit !== null} title={couponEdit?.id ? t('offers.editCoupon', { name: couponEdit.code }) : t('offers.addCoupon')}
        submitLabel={t('offers.save')} busy={busy} error={generalError} onCancel={() => setCouponEdit(null)} onSubmit={submitCoupon}>
        <Field id="coupon-code" label={t('offers.code')} hint={t('offers.codeHint')}>
          <input id="coupon-code" className="form-control text-uppercase" maxLength={20} autoComplete="off" value={couponFormState.code} onChange={setCouponField('code')} />
        </Field>
        <Field id="coupon-kind" label={t('offers.kind')}>
          <select id="coupon-kind" className="form-select" value={couponFormState.kind} onChange={setCouponField('kind')}>
            <option value="Percent">{t('offers.kindPercent')}</option>
            <option value="Amount">{t('offers.kindAmount')}</option>
          </select>
        </Field>
        <Field id="coupon-value" label={couponFormState.kind === 'Percent' ? t('offers.valuePercent') : t('offers.valueAmount')}>
          <input id="coupon-value" className="form-control" inputMode="decimal" value={couponFormState.value} onChange={setCouponField('value')} />
        </Field>
        <Field id="coupon-min" label={t('offers.minBill')}>
          <input id="coupon-min" className="form-control" inputMode="decimal" value={couponFormState.minBill} onChange={setCouponField('minBill')} />
        </Field>
        {couponFormState.kind === 'Percent' && (
          <Field id="coupon-max" label={t('offers.maxDiscount')}>
            <input id="coupon-max" className="form-control" inputMode="decimal" value={couponFormState.maxDiscount} onChange={setCouponField('maxDiscount')} />
          </Field>
        )}
        <Field id="coupon-from" label={t('offers.from')}>
          <input id="coupon-from" type="date" className="form-control" value={couponFormState.validFrom} onChange={setCouponField('validFrom')} />
        </Field>
        <Field id="coupon-to" label={t('offers.to')}>
          <input id="coupon-to" type="date" className="form-control" value={couponFormState.validTo} onChange={setCouponField('validTo')} />
        </Field>
        <Field id="coupon-uses" label={t('offers.maxUses')}>
          <input id="coupon-uses" className="form-control" inputMode="numeric" value={couponFormState.maxUses} onChange={setCouponField('maxUses')} />
        </Field>
        <div className="pos-check">
          <input id="coupon-active" type="checkbox" className="form-check-input" checked={couponFormState.active}
            onChange={(e) => setCouponFormState((f) => ({ ...f, active: e.target.checked }))} />
          <label htmlFor="coupon-active" className="mb-0 fw-semibold">{t('offers.on')}</label>
        </div>
      </FormDialog>

      <FormDialog open={groupEdit !== null} title={groupEdit?.id ? t('offers.editGroup', { name: groupEdit.name }) : t('offers.addGroup')}
        submitLabel={t('offers.save')} busy={busy} error={generalError} onCancel={() => setGroupEdit(null)} onSubmit={submitGroup}>
        <Field id="group-name" label={t('offers.groupName')}>
          <input id="group-name" className="form-control" maxLength={40} autoComplete="off" value={groupForm.name} onChange={setGroupField('name')} />
        </Field>
        <Field id="group-percent" label={t('offers.groupPercent')}>
          <input id="group-percent" className="form-control" inputMode="decimal" value={groupForm.discountPercent} onChange={setGroupField('discountPercent')} />
        </Field>
      </FormDialog>

      <ConfirmDialog open={!!deleting} title={t('offers.deleteTitle', { name: deleting?.name ?? '' })} message={t('offers.deleteHint')}
        confirmLabel={t('offers.delete')} danger onCancel={() => setDeleting(null)} onConfirm={confirmDelete} />
    </main>
  );
}
