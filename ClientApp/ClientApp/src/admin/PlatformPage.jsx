import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import StateMessage from '../ui/StateMessage';
import Pager, { usePaged } from '../ui/Pager';
import FormDialog from '../ui/FormDialog';
import ConfirmDialog from '../ui/ConfirmDialog';
import RowMenu from '../ui/RowMenu';
import { readErrors, send, Field } from '../ui/forms';
import { parseServerDate } from '../ui/format';
import { outletTypeName } from './outletTypeName';
import LaunchOfferLine from './LaunchOfferLine';
import '../components/OrderHistory.css';
import './StaffPage.css';
import './PlatformPage.css';

const EMPTY_FORM = { restaurantName: '', outletName: '', ownerName: '', ownerEmail: '', ownerPassword: '', outletType: '', capabilities: [] };
const rupees = (value) => '₹' + Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const formatDate = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const PAY_STATUS_BADGE = {
  claimed: 'bg-warning-subtle text-warning-emphasis',
  confirmed: 'bg-success-subtle text-success-emphasis',
  rejected: 'bg-secondary-subtle text-secondary-emphasis',
};

// C9: ticking a feature also ticks what it needs (QR ordering needs tables).
function withNeeds(all, keys) {
    const result = new Set(keys);
    let added = true;
    while (added) {
        added = false;
        all.forEach((c) => {
            if (!result.has(c.key)) return;
            (c.dependsOn ?? []).forEach((d) => {
                if (!result.has(d)) {
                    result.add(d);
                    added = true;
                }
            });
        });
    }
    return [...result];
}

// C9: unticking a feature also unticks the features that need it.
function withoutDependents(all, keys, removed) {
    const result = new Set(keys);
    result.delete(removed);
    let dropped = true;
    while (dropped) {
        dropped = false;
        all.forEach((c) => {
            if (result.has(c.key) && (c.dependsOn ?? []).some((d) => !result.has(d))) {
                result.delete(c.key);
                dropped = true;
            }
        });
    }
    return [...result];
}

// C9b: the next ticked list in registry order after ticking or unticking one feature.
function nextCapabilities(all, current, key, on) {
    const next = on ? withNeeds(all, [...current, key]) : withoutDependents(all, current, key);
    return all.map((c) => c.key).filter((k) => next.includes(k));
}

export default function PlatformPage() {
    const t = useT();
    const { showToast } = useToast();

    const [tenants, setTenants] = useState([]);
    const [loadState, setLoadState] = useState('loading');
    const [adding, setAdding] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState(null);
    const [demoFor, setDemoFor] = useState(null);
    const [supportFor, setSupportFor] = useState(null);
    const [search, setSearch] = useState('');
    const [paying, setPaying] = useState(null);
    const [payments, setPayments] = useState([]);
    const [paymentsBusy, setPaymentsBusy] = useState(false);
    const [rejectingPayment, setRejectingPayment] = useState(null);
    const [payForm, setPayForm] = useState({ plan: 'monthly', amount: '', reference: '' });
    const [prices, setPrices] = useState({ monthly: 500, yearly: 5000 });
    const [editingSub, setEditingSub] = useState(null);
    const [subForm, setSubForm] = useState({ plan: 'monthly', paidUntil: '', graceDays: '', autoSuspend: true, priceTier: '' });
    const [types, setTypes] = useState(null);
    const [typesState, setTypesState] = useState('idle');
    const [editing, setEditing] = useState(null);
    const [featureForm, setFeatureForm] = useState({ outletType: '', capabilities: [] });

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/platform/tenants');
            if (res.ok) {
                setTenants(await res.json());
                setLoadState('ready');
            } else {
                setLoadState('error');
            }
        } catch {
            setLoadState('error');
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const lastOrder = (value) => {
        const date = parseServerDate(value);
        return date ? date.toLocaleString() : t('platform.never');
    };

    const setField = (name) => (e) => setForm({ ...form, [name]: e.target.value });

    const submit = async () => {
        const required = ['outletType', 'restaurantName', 'outletName', 'ownerName', 'ownerEmail', 'ownerPassword'];
        const missing = {};
        required.forEach((name) => {
            if (form[name].trim() === '') {
                missing[name.toLowerCase()] = t('platform.required');
            }
        });
        if (Object.keys(missing).length > 0) {
            setErrors(missing);
            return;
        }
        const body = {
            restaurantName: form.restaurantName.trim(),
            outletName: form.outletName.trim(),
            ownerName: form.ownerName.trim(),
            ownerEmail: form.ownerEmail.trim(),
            ownerPassword: form.ownerPassword,
            outletType: form.outletType,
            capabilities: form.capabilities
        };
        setBusy(true);
        try {
            const res = await send('/api/platform/tenants', 'POST', body);
            if (!res.ok) {
                setErrors(await readErrors(res));
            } else {
                showToast(t('platform.added'));
                setAdding(false);
                setForm(EMPTY_FORM);
                load();
            }
        } finally {
            setBusy(false);
        }
    };

    // A sample menu and three orders of today in an empty restaurant, for demos. P6-06b (Mahesh, 15 Dec 2026): a grocery
    // store gets the starter products on sale at sample prices instead (grocery-demo).
    const fillDemo = async () => {
        const tenant = demoFor;
        setDemoFor(null);
        const res = await send(`/api/platform/tenants/${tenant.id}/${tenant.outletType === 'grocery' ? 'grocery-demo' : 'demo'}`, 'POST', {});
        if (res.ok) {
            showToast(t('platform.demoDone', { name: tenant.name }));
            load();
        } else {
            const errors = await readErrors(res);
            showToast(errors.general || t('common.error'), 'error');
        }
    };

    const openSupport = async () => {
        const tenant = supportFor;
        setSupportFor(null);
        const res = await send(`/api/platform/tenants/${tenant.id}/support-login`, 'POST', {});
        if (res.ok) window.location.assign('/');
        else showToast((await readErrors(res)).support ?? t('common.error'), 'danger');
    };

    const isLockedUntil = (until) => !!until && Date.parse(until) > Date.now();

    const unlockOwner = async (tenant) => {
        const res = await send(`/api/platform/tenants/${tenant.id}/owner/unlock`, 'POST');
        if (res.ok) {
            showToast(t('platform.unlockedToast', { name: tenant.name }));
            load();
        } else {
            showToast((await readErrors(res)).general || t('common.error'), 'error');
        }
    };

    const changeStatus = async (tenant, active) => {
        const res = await send(`/api/platform/tenants/${tenant.id}/${active ? 'enable' : 'disable'}`, 'POST');
        setConfirm(null);
        if (res.ok) {
            showToast(t(active ? 'platform.enabledToast' : 'platform.disabledToast', { name: tenant.name }));
            load();
        } else {
            showToast(t('common.error'));
        }
    };

    // Subscription column: free use, trial / paid-up date, overdue, stopped.
    const subscriptionText = (tenant) => {
        if (!tenant.paidUntil) return t('platform.sub.none');
        const date = new Date(`${tenant.paidUntil}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        return t(`platform.sub.${tenant.state}`, { date });
    };

    const loadPayments = useCallback(async (tenantId) => {
        setPaymentsBusy(true);
        try {
            const res = await fetch(`/api/platform/tenants/${tenantId}/payments`);
            if (res.ok) {
                const list = await res.json();
                setPayments(Array.isArray(list) ? list : []);
            } else {
                setPayments([]);
            }
        } catch {
            setPayments([]);
        } finally {
            setPaymentsBusy(false);
        }
    }, []);

    // Prices come from the server when the dialog opens, matched to the business's tier (full vs shop).
    const openPay = async (tenant) => {
        setPaying(tenant);
        setPayments([]);
        setRejectingPayment(null);
        setErrors({});
        let current = prices;
        try {
            const [plansRes] = await Promise.all([
                fetch('/api/signup/plans'),
                loadPayments(tenant.id),
            ]);
            if (plansRes?.ok) {
                const data = await plansRes.json();
                const tierPrices = Array.isArray(data?.tiers) ? data.tiers.find((x) => x.key === (tenant.tier || 'full')) : null;
                current = { monthly: tierPrices?.monthly ?? data.monthly, yearly: tierPrices?.yearly ?? data.yearly };
                setPrices(current);
            }
        } catch {
            // keeps the last prices
        }
        setPayForm({ plan: 'monthly', amount: String(current.monthly), reference: '' });
    };

    const confirmClaimedPayment = async (payment) => {
        if (!paying) return;
        setPaymentsBusy(true);
        const res = await send(`/api/platform/tenants/${paying.id}/payments/${payment.id}/confirm`, 'POST', {});
        setPaymentsBusy(false);
        if (res.ok) {
            showToast(t('platform.payConfirmedToast'));
            loadPayments(paying.id);
            load();
        } else {
            showToast((await readErrors(res)).general || t('common.error'), 'error');
        }
    };

    const rejectClaimedPayment = async () => {
        const payment = rejectingPayment;
        const tenant = paying;
        setRejectingPayment(null);
        if (!payment || !tenant) return;
        setPaymentsBusy(true);
        const res = await send(`/api/platform/tenants/${tenant.id}/payments/${payment.id}/reject`, 'POST', {});
        setPaymentsBusy(false);
        if (res.ok) {
            const data = await res.json();
            showToast(data.paidUntil
                ? t('platform.payRejectedToast', { date: formatDate(data.paidUntil) })
                : t('platform.payRejectedNoneToast'));
            loadPayments(tenant.id);
            load();
        } else {
            showToast((await readErrors(res)).general || t('common.error'), 'error');
        }
    };

    const changePlan = (plan) => setPayForm({ ...payForm, plan, amount: String(plan === 'yearly' ? prices.yearly : prices.monthly) });

    const savePay = async () => {
        setBusy(true);
        const res = await send(`/api/platform/tenants/${paying.id}/payments`, 'POST', {
            plan: payForm.plan, amount: Number(payForm.amount), reference: payForm.reference.trim() || null,
        });
        setBusy(false);
        if (!res.ok) {
            setErrors(await readErrors(res));
            return;
        }
        const data = await res.json();
        const date = formatDate(data.paidUntil);
        showToast(t('platform.paymentSaved', { name: paying.name, date }));
        setPaying(null);
        load();
    };

    const openSub = (tenant) => {
        setEditingSub(tenant);
        setErrors({});
        setSubForm({
            plan: tenant.plan || 'monthly',
            paidUntil: tenant.paidUntil || '',
            graceDays: tenant.graceDays ?? '',
            autoSuspend: tenant.autoSuspend !== false,
            priceTier: tenant.priceTier || '',
        });
    };

    const saveSub = async () => {
        const tenant = editingSub;
        const paidUntil = subForm.paidUntil.trim() || null;
        const graceText = String(subForm.graceDays).trim();
        setBusy(true);
        try {
            const res = await send(`/api/platform/tenants/${tenant.id}/subscription`, 'PUT', {
                plan: paidUntil ? subForm.plan : null,
                paidUntil,
                graceDays: graceText === '' ? null : Number(graceText),
                autoSuspend: subForm.autoSuspend,
                priceTier: subForm.priceTier || null,
            });
            if (!res.ok) {
                setErrors(await readErrors(res));
                return;
            }
            showToast(t('platform.subSaved', { name: tenant.name }));
            setEditingSub(null);
            load();
        } finally {
            setBusy(false);
        }
    };

    // C9: the outlet types and every feature come from the server when Add business or Features opens (once).
    const openAdd = async () => {
        setAdding(true);
        setErrors({});
        setForm(EMPTY_FORM);
        await loadTypes();
    };

    const loadTypes = async () => {
        if (types) return;
        setTypesState('loading');
        try {
            const res = await fetch('/api/platform/outlet-types');
            const data = res.ok ? await res.json() : null;
            if (data && Array.isArray(data.types) && Array.isArray(data.capabilities)) {
                setTypes(data);
                setTypesState('ready');
            } else {
                setTypesState('error');
            }
        } catch {
            setTypesState('error');
        }
    };

    const chooseType = (key) => {
        const type = (types?.types ?? []).find((x) => x.key === key);
        setForm({ ...form, outletType: key, capabilities: type ? [...type.capabilities] : [] });
    };

    const toggleCapability = (key, on) => {
        setForm({ ...form, capabilities: nextCapabilities(types?.capabilities ?? [], form.capabilities, key, on) });
    };

    // C9b: change the outlet type or single features of a business later. Businesses added before C9 are custom with every feature.
    const openFeatures = async (tenant) => {
        setEditing(tenant);
        setErrors({});
        setFeatureForm({ outletType: tenant.outletType ?? 'custom', capabilities: tenant.capabilities ?? [] });
        await loadTypes();
    };

    const chooseEditType = (key) => {
        const type = (types?.types ?? []).find((x) => x.key === key);
        setFeatureForm({ outletType: key, capabilities: type ? [...type.capabilities] : featureForm.capabilities });
    };

    const toggleEditCapability = (key, on) => {
        setFeatureForm({ ...featureForm, capabilities: nextCapabilities(types?.capabilities ?? [], featureForm.capabilities, key, on) });
    };

    const saveFeatures = async () => {
        const tenant = editing;
        setBusy(true);
        try {
            const res = await send(`/api/platform/tenants/${tenant.id}/features`, 'PUT', { outletType: featureForm.outletType, capabilities: featureForm.capabilities });
            if (!res.ok) {
                setErrors(await readErrors(res));
            } else {
                showToast(t('platform.featuresSaved', { name: tenant.name }));
                setEditing(null);
                load();
            }
        } finally {
            setBusy(false);
        }
    };

    const editType = (types?.types ?? []).find((x) => x.key === featureForm.outletType);
    const editIsCustom = featureForm.outletType === 'custom' || (!!editType && (editType.capabilities.length !== featureForm.capabilities.length
        || editType.capabilities.some((k) => !featureForm.capabilities.includes(k))));

    const chosenType = (types?.types ?? []).find((x) => x.key === form.outletType);
    const isCustom = !!chosenType && (chosenType.capabilities.length !== form.capabilities.length
        || chosenType.capabilities.some((k) => !form.capabilities.includes(k)));

    const query = search.trim().toLowerCase();
    const shownTenants = query ? tenants.filter((x) => (x.name ?? '').toLowerCase().includes(query)) : tenants;
    const { page, pageCount, pageItems, setPage, total } = usePaged(shownTenants, 50);

    return (
        <main className="pos-page pos-platform-page">
            <div className="pos-page-head">
                <h1>{t('platform.title')}</h1>
                <button type="button" className="btn btn-primary px-3" onClick={openAdd}>
                    {t('platform.add')}
                </button>
            </div>
            <LaunchOfferLine />
            {loadState === 'loading' && <StateMessage kind="loading" />}
            {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
            {loadState === 'ready' && tenants.length === 0 && <StateMessage kind="empty" message={t('platform.empty')} />}
            {loadState === 'ready' && tenants.length > 0 && (
                <div className="mb-2" style={{ maxWidth: 360 }}>
                    <label htmlFor="platform-search" className="form-label">{t('platform.search')}</label>
                    <input id="platform-search" type="search" className="form-control" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
            )}
            {loadState === 'ready' && tenants.length > 0 && shownTenants.length === 0 && <StateMessage kind="empty" message={t('platform.noMatch')} />}
            {loadState === 'ready' && shownTenants.length > 0 && (
                <div className="pos-card table-responsive pos-platform-table-wrap">
                    <table className="table align-middle pos-platform-table">
                        <thead>
                            <tr>
                                <th>{t('platform.restaurant')}</th>
                                <th>{t('platform.outletType')}</th>
                                <th className="pos-platform-num">{t('platform.outlets')}</th>
                                <th className="pos-platform-num">{t('platform.staff')}</th>
                                <th>{t('platform.lastOrder')}</th>
                                <th>{t('platform.subscription')}</th>
                                <th>{t('staff.status')}</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {pageItems.map((tenant) => {
                                const typeKey = tenant.outletType ?? 'custom';
                                const typeLabel = typeKey === 'custom'
                                    ? t('platform.customShort')
                                    : outletTypeName(t, typeKey, typeKey);
                                return (
                                    <tr key={tenant.id}>
                                        <td className="fw-semibold pos-platform-name-cell" data-label={t('platform.restaurant')}>{tenant.name}</td>
                                        <td data-label={t('platform.outletType')}>{typeLabel}</td>
                                        <td className="pos-platform-num" data-label={t('platform.outlets')}>{tenant.outletCount}</td>
                                        <td className="pos-platform-num" data-label={t('platform.staff')}>{tenant.staffCount}</td>
                                        <td className="pos-platform-date" data-label={t('platform.lastOrder')}>{lastOrder(tenant.lastOrderAt)}</td>
                                        <td data-label={t('platform.subscription')} className={`pos-platform-sub${tenant.state === 'suspended' ? ' text-danger fw-semibold' : tenant.state === 'overdue' ? ' text-warning fw-semibold' : ''}`}>{subscriptionText(tenant)}</td>
                                        <td data-label={t('staff.status')}>
                                            <span className={`pos-status ${tenant.isActive ? 'pos-status-active' : 'pos-status-inactive'}`}>
                                                {tenant.isActive ? t('platform.active') : t('platform.disabled')}
                                            </span>
                                        </td>
                                        <td className="pos-platform-actions-cell">
                                            <div className="pos-platform-actions">
                                                <button type="button" className="btn btn-outline-primary btn-sm px-2" onClick={() => openFeatures(tenant)}>{t('platform.editFeatures')}</button>
                                                <RowMenu label={t('platform.more')}>
                                                    <button type="button" className="pos-more-item" onClick={() => openPay(tenant)}>{t('platform.payment')}</button>
                                                    <button type="button" className="pos-more-item" onClick={() => openSub(tenant)}>{t('platform.subAction')}</button>
                                                    <a className="pos-more-item" href={`/platform/tenants/${tenant.id}/activity`}>{t('platform.activity')}</a>
                                                    {!tenant.lastOrderAt && (
                                                        <button type="button" className="pos-more-item" onClick={() => setDemoFor(tenant)}>{t('platform.demo')}</button>
                                                    )}
                                                    {tenant.isActive && (
                                                        <button type="button" className="pos-more-item" onClick={() => setSupportFor(tenant)}>{t('platform.support')}</button>
                                                    )}
                                                    {isLockedUntil(tenant.ownerLockedUntil) && (
                                                        <button type="button" className="pos-more-item" onClick={() => unlockOwner(tenant)}>{t('platform.unlockOwner')}</button>
                                                    )}
                                                    {tenant.isActive
                                                        ? <button type="button" className="pos-more-item text-danger" onClick={() => setConfirm(tenant)}>{t('platform.disable')}</button>
                                                        : <button type="button" className="pos-more-item" onClick={() => changeStatus(tenant, true)}>{t('platform.enable')}</button>}
                                                </RowMenu>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            {loadState === 'ready' && <Pager page={page} pageCount={pageCount} total={total} onPage={setPage} />}
            <FormDialog open={!!paying && !rejectingPayment} title={t('platform.paymentTitle', { name: paying?.name ?? '' })} submitLabel={t('platform.paymentSave')} busy={busy}
                error={errors.general !== undefined ? (errors.general || t('common.error')) : null}
                onCancel={() => setPaying(null)} onSubmit={savePay}>
                <div>
                    <div className="form-label mb-2">{t('platform.payments')}</div>
                    {paymentsBusy && payments.length === 0 ? (
                        <p className="text-body-secondary small mb-0">{t('common.loading')}</p>
                    ) : payments.length === 0 ? (
                        <p className="text-body-secondary small mb-0">{t('platform.paymentsEmpty')}</p>
                    ) : (
                        <div className="d-flex flex-column gap-2" style={{ maxHeight: 220, overflowY: 'auto' }}>
                            {payments.map((p) => {
                                const status = p.status || 'confirmed';
                                return (
                                    <div key={p.id} className="border rounded p-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
                                        <div>
                                            <div className="fw-semibold">
                                                {rupees(p.amount)} · {p.plan}
                                                <span className={`badge ms-2 ${PAY_STATUS_BADGE[status] ?? PAY_STATUS_BADGE.confirmed}`}>
                                                    {t(`platform.payStatus.${status}`)}
                                                </span>
                                            </div>
                                            <div className="small text-body-secondary">
                                                {formatDate(p.periodFrom)} – {formatDate(p.periodTo)}{p.reference ? ` · ${p.reference}` : ''}
                                            </div>
                                        </div>
                                        {status === 'claimed' && (
                                            <div className="d-flex gap-2">
                                                <button type="button" className="btn btn-outline-primary btn-sm" disabled={paymentsBusy} onClick={() => confirmClaimedPayment(p)}>
                                                    {t('platform.payConfirm')}
                                                </button>
                                                <button type="button" className="btn btn-outline-danger btn-sm" disabled={paymentsBusy} onClick={() => setRejectingPayment(p)}>
                                                    {t('platform.payReject')}
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
                <Field id="pay-plan" label={t('platform.plan')} error={errors.plan}>
                    <select id="pay-plan" className="form-select" value={payForm.plan} onChange={(e) => changePlan(e.target.value)}>
                        <option value="monthly">{t('platform.planMonthly', { price: prices.monthly })}</option>
                        <option value="yearly">{t('platform.planYearly', { price: prices.yearly })}</option>
                    </select>
                </Field>
                <Field id="pay-amount" label={t('platform.amount')} error={errors.amount}>
                    <input id="pay-amount" type="number" min="0" step="1" className="form-control" value={payForm.amount}
                        onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
                </Field>
                <Field id="pay-reference" label={t('platform.reference')} error={errors.reference}>
                    <input id="pay-reference" className="form-control" maxLength={60} value={payForm.reference}
                        onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} />
                </Field>
            </FormDialog>
            <FormDialog open={!!editingSub} title={t('platform.subTitle', { name: editingSub?.name ?? '' })} submitLabel={t('platform.subSave')} busy={busy}
                error={errors.general !== undefined ? (errors.general || t('common.error')) : null}
                onCancel={() => setEditingSub(null)} onSubmit={saveSub}>
                <Field id="sub-plan" label={t('platform.plan')} error={errors.plan}>
                    <select id="sub-plan" className="form-select" value={subForm.plan} onChange={(e) => setSubForm({ ...subForm, plan: e.target.value })}>
                        <option value="trial">{t('platform.subPlanTrial')}</option>
                        <option value="monthly">{t('platform.subPlanMonthly')}</option>
                        <option value="yearly">{t('platform.subPlanYearly')}</option>
                    </select>
                </Field>
                <Field id="sub-paidUntil" label={t('platform.subPaidUntil')} error={errors.paiduntil}>
                    <input id="sub-paidUntil" type="date" className="form-control" value={subForm.paidUntil}
                        onChange={(e) => setSubForm({ ...subForm, paidUntil: e.target.value })} />
                </Field>
                <Field id="sub-graceDays" label={t('platform.subGraceDays')} error={errors.gracedays}>
                    <input id="sub-graceDays" type="number" min="0" max="60" className="form-control" value={subForm.graceDays}
                        onChange={(e) => setSubForm({ ...subForm, graceDays: e.target.value })} />
                </Field>
                <div className="form-check">
                    <input id="sub-neverStop" type="checkbox" className="form-check-input" checked={!subForm.autoSuspend}
                        onChange={(e) => setSubForm({ ...subForm, autoSuspend: !e.target.checked })} />
                    <label className="form-check-label" htmlFor="sub-neverStop">{t('platform.subNeverStop')}</label>
                </div>
                <Field id="sub-priceTier" label={t('platform.subPriceTier')} error={errors.pricetier}>
                    <select id="sub-priceTier" className="form-select" value={subForm.priceTier}
                        onChange={(e) => setSubForm({ ...subForm, priceTier: e.target.value })}>
                        <option value="">{t('platform.subTierAuto')}</option>
                        <option value="full">{t('pricing.fullTitle')}</option>
                        <option value="shop">{t('platform.subTierShop')}</option>
                    </select>
                </Field>
            </FormDialog>
            <ConfirmDialog open={rejectingPayment !== null} title={t('platform.payRejectTitle')}
                message={rejectingPayment && paying ? t('platform.payRejectMessage', { amount: rupees(rejectingPayment.amount), name: paying.name }) : ''}
                confirmLabel={t('platform.payRejectYes')} danger onConfirm={rejectClaimedPayment} onCancel={() => setRejectingPayment(null)} />
            <FormDialog open={adding} title={t('platform.add')} submitLabel={t('platform.create')} busy={busy}
                error={errors.general !== undefined ? (errors.general || t('common.error')) : null}
                onCancel={() => setAdding(false)} onSubmit={submit}>
                <Field id="platform-type" label={t('platform.outletType')} error={errors.outlettype}>
                    <select id="platform-type" className="form-select" value={form.outletType} onChange={(e) => chooseType(e.target.value)} disabled={!types}>
                        <option value="">{t('platform.chooseType')}</option>
                        {(types?.types ?? []).map((x) => <option key={x.key} value={x.key}>{outletTypeName(t, x.key, x.name)}</option>)}
                    </select>
                </Field>
                {typesState === 'loading' && <p className="pos-hint">{t('platform.typesLoading')}</p>}
                {typesState === 'error' && <div className="alert alert-danger py-2 mb-0" role="alert">{t('platform.typesError')}</div>}
                {chosenType && (
                    <fieldset>
                        <legend className="form-label fs-6 mb-1">{t('platform.features')}</legend>
                        <p className="pos-hint mt-0">{t('platform.featuresHint')}</p>
                        {types.capabilities.map((c) => (
                            <div className="form-check" key={c.key}>
                                <input className="form-check-input" type="checkbox" id={`platform-cap-${c.key}`}
                                    checked={form.capabilities.includes(c.key)} onChange={(e) => toggleCapability(c.key, e.target.checked)} />
                                <label className="form-check-label" htmlFor={`platform-cap-${c.key}`} title={c.description}>{c.name}</label>
                            </div>
                        ))}
                        {isCustom && <p className="pos-hint">{t('platform.custom')}</p>}
                        {errors.capabilities && <div className="invalid-feedback d-block">{errors.capabilities}</div>}
                    </fieldset>
                )}
                <Field id="platform-restaurant" label={t('platform.restaurantName')} error={errors.restaurantname}>
                    <input className="form-control" id="platform-restaurant" value={form.restaurantName} onChange={setField('restaurantName')} maxLength={200} />
                </Field>
                <Field id="platform-outlet" label={t('platform.outletName')} hint={t('platform.outletHint')} error={errors.outletname}>
                    <input className="form-control" id="platform-outlet" value={form.outletName} onChange={setField('outletName')} maxLength={200} />
                </Field>
                <Field id="platform-owner" label={t('platform.ownerName')} error={errors.ownername}>
                    <input className="form-control" id="platform-owner" value={form.ownerName} onChange={setField('ownerName')} maxLength={100} />
                </Field>
                <Field id="platform-email" label={t('platform.ownerEmail')} error={errors.owneremail}>
                    <input className="form-control" id="platform-email" value={form.ownerEmail} onChange={setField('ownerEmail')} type="email" autoComplete="off" />
                </Field>
                <Field id="platform-password" label={t('platform.ownerPassword')} hint={t('platform.passwordHint')} error={errors.ownerpassword}>
                    <input className="form-control" id="platform-password" value={form.ownerPassword} onChange={setField('ownerPassword')} type="password" autoComplete="new-password" />
                </Field>
            </FormDialog>
            <FormDialog open={!!editing} title={t('platform.featuresTitle', { name: editing?.name ?? '' })} submitLabel={t('platform.featuresSave')} busy={busy}
                error={errors.general !== undefined ? (errors.general || t('common.error')) : null}
                onCancel={() => setEditing(null)} onSubmit={saveFeatures}>
                <Field id="platform-edit-type" label={t('platform.outletType')} error={errors.outlettype}>
                    <select id="platform-edit-type" className="form-select" value={featureForm.outletType} onChange={(e) => chooseEditType(e.target.value)} disabled={!types}>
                        {(types?.types ?? []).map((x) => <option key={x.key} value={x.key}>{outletTypeName(t, x.key, x.name)}</option>)}
                        <option value="custom">{t('platform.customType')}</option>
                    </select>
                </Field>
                {typesState === 'loading' && <p className="pos-hint">{t('platform.typesLoading')}</p>}
                {typesState === 'error' && <div className="alert alert-danger py-2 mb-0" role="alert">{t('platform.typesError')}</div>}
                {types && (
                    <fieldset>
                        <legend className="form-label fs-6 mb-1">{t('platform.features')}</legend>
                        <p className="pos-hint mt-0">{t('platform.editHint')}</p>
                        {types.capabilities.map((c) => (
                            <div className="form-check" key={c.key}>
                                <input className="form-check-input" type="checkbox" id={`platform-edit-cap-${c.key}`}
                                    checked={featureForm.capabilities.includes(c.key)} onChange={(e) => toggleEditCapability(c.key, e.target.checked)} />
                                <label className="form-check-label" htmlFor={`platform-edit-cap-${c.key}`} title={c.description}>{c.name}</label>
                            </div>
                        ))}
                        {editIsCustom && <p className="pos-hint">{t('platform.custom')}</p>}
                        {errors.capabilities && <div className="invalid-feedback d-block">{errors.capabilities}</div>}
                    </fieldset>
                )}
            </FormDialog>
            <ConfirmDialog open={confirm !== null} title={t('platform.disableTitle', { name: confirm?.name ?? '' })} message={t('platform.disableHint')}
                confirmLabel={t('platform.disable')} danger onConfirm={() => changeStatus(confirm, false)} onCancel={() => setConfirm(null)} />
            <ConfirmDialog open={demoFor !== null} title={t('platform.demoTitle', { name: demoFor?.name ?? '' })} message={t(demoFor?.outletType === 'grocery' ? 'platform.demoHintGrocery' : 'platform.demoHint')}
                confirmLabel={t('platform.demo')} onConfirm={fillDemo} onCancel={() => setDemoFor(null)} />
            <ConfirmDialog open={supportFor !== null} title={t('platform.supportTitle')} message={t('platform.supportHint')}
                confirmLabel={t('platform.supportOpen')} onConfirm={openSupport} onCancel={() => setSupportFor(null)} />
        </main>
    );
}
