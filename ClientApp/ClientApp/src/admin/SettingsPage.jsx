import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { onPhoneAlone } from '../phone/where';
import { usePhoneWords } from '../phone/words';
import StateMessage from '../ui/StateMessage';
import { readErrors, Field } from '../ui/forms';
import { outletTypeName } from './outletTypeName';
import { useGroceryOnly } from '../CapabilityContext';
import { SETTINGS_SECTION_CAPABILITIES, useCapabilities } from '../CapabilityContext';
import '../components/OrderHistory.css';
import './StaffPage.css';

function formatQuickAmounts(list) {
    return Array.isArray(list) && list.length > 0 ? list.join(', ') : '';
}

function parseQuickAmountsText(value) {
    const trimmed = value.trim();
    if (!trimmed) return { value: null };
    const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return { errorKey: 'settings.quickAmountsInvalid' };
    const numbers = [];
    const seen = new Set();
    for (const part of parts) {
        if (!/^-?\d+$/.test(part)) return { errorKey: 'settings.quickAmountsInvalid' };
        const n = Number(part);
        if (!Number.isSafeInteger(n) || n < 1 || n > 100000) return { errorKey: 'settings.quickAmountsRange' };
        if (seen.has(n)) return { errorKey: 'settings.quickAmountsDuplicate' };
        seen.add(n);
        numbers.push(n);
    }
    if (numbers.length > 8) return { errorKey: 'settings.quickAmountsTooMany' };
    return { value: numbers.sort((a, b) => a - b) };
}

// C9c: the platform sets the outlet type and its features (kitchen screen, simple counter, tables, QR ordering, loyalty ...).
// The owner sees the type here and keeps the operational settings. The kitchen screen and simple counter values from the
// server are sent back unchanged on save, so the server's 403 for those switches never triggers from this page.
export default function SettingsPage() {
    const t = useT();
    // OFFA16a: in the offline app the owner decides alone, and it is only for India.
    const alone = onPhoneAlone();
    const w = usePhoneWords();
    const { showToast } = useToast();
    // FIX7: the first token belongs to token numbers; without them the section is only the business day.
    const { has } = useCapabilities();
    const tokensOn = has(SETTINGS_SECTION_CAPABILITIES.tokens);
    // GROCUI6 (22 Dec 2026): order types, dishes and charges mean nothing in a grocery-only store; their saved values stay as they are.
    const groceryOnly = useGroceryOnly();

    // Common time zones for the outlets we sell to, India first. A saved zone that is not listed is still shown.
    const TIME_ZONES = [
        ['Asia/Kolkata', 'India (UTC+05:30)'],
        ['Asia/Kathmandu', 'Nepal (UTC+05:45)'],
        ['Asia/Colombo', 'Sri Lanka (UTC+05:30)'],
        ['Asia/Dhaka', 'Bangladesh (UTC+06:00)'],
        ['Asia/Karachi', 'Pakistan (UTC+05:00)'],
        ['Asia/Dubai', 'UAE (UTC+04:00)'],
        ['Asia/Riyadh', 'Saudi Arabia (UTC+03:00)'],
        ['Asia/Singapore', 'Singapore (UTC+08:00)'],
        ['Africa/Nairobi', 'Kenya (UTC+03:00)'],
        ['Europe/London', 'United Kingdom (UTC+00:00 / +01:00)'],
        ['America/New_York', 'USA East (UTC−05:00 / −04:00)'],
        ['America/Los_Angeles', 'USA West (UTC−08:00 / −07:00)'],
        ['Australia/Sydney', 'Australia, Sydney (UTC+10:00 / +11:00)'],
    ];

    const [form, setForm] = useState(null);
    const [quickKgText, setQuickKgText] = useState('');
    const [quickLitreText, setQuickLitreText] = useState('');
    const [outletType, setOutletType] = useState(null);
    const [loadState, setLoadState] = useState('loading');
    const hadTables = useRef(null);
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/admin/settings');
            if (res.ok) {
                const data = await res.json();
                setForm(data);
                hadTables.current = data.dineInEnabled;
                setQuickKgText(formatQuickAmounts(data.quickAmountsKg));
                setQuickLitreText(formatQuickAmounts(data.quickAmountsLitre));
                setLoadState('ready');
            } else {
                setLoadState('error');
            }
        } catch (error) {
            setLoadState('error');
        }
    }, []);

    // The outlet type is only shown; when it cannot be read the page still works.
    const loadType = useCallback(async () => {
        try {
            const res = await fetch('/api/admin/settings/outlet-type');
            if (!res.ok) {
                setOutletType(null);
                return;
            }
            const data = await res.json();
            setOutletType(data && typeof data.name === 'string' ? data : null);
        } catch (error) {
            setOutletType(null);
        }
    }, []);

    useEffect(() => {
        load();
        loadType();
    }, [load, loadType]);

    const check = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.checked }));
    const text = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const checkbox = (key, id, label) => (
        <div className="pos-check" key={id}>
            <input id={id} type="checkbox" className="form-check-input" checked={!!form[key]} onChange={check(key)} />
            <label htmlFor={id} className="mb-0 fw-semibold">{t(label)}</label>
        </div>
    );

    const save = async (e) => {
        e.preventDefault();
        const kgParsed = parseQuickAmountsText(quickKgText);
        const litreParsed = parseQuickAmountsText(quickLitreText);
        const localErrors = {};
        if (kgParsed.errorKey) localErrors.quickamountskg = t(kgParsed.errorKey);
        if (litreParsed.errorKey) localErrors.quickamountslitre = t(litreParsed.errorKey);
        if (Object.keys(localErrors).length > 0) {
            setErrors(localErrors);
            return;
        }
        const body = {
            ...form,
            firstToken: Number(form.firstToken),
            businessDayStartHour: Number(form.businessDayStartHour),
            maxItemQuantity: Number(form.maxItemQuantity),
            // KDSR2: sent only when the server gave it (older screens and tests send the same body as before).
            ...(form.readyTokenMinutes != null ? { readyTokenMinutes: Number(form.readyTokenMinutes) } : {}),
            // KDS4: sent only when the server gave it, like readyTokenMinutes.
            ...(form.lateAfterMinutes != null ? { lateAfterMinutes: Number(form.lateAfterMinutes) } : {}),
            // CHG1b: sent only when the server gave them, like lateAfterMinutes.
            ...(form.packingCharge != null ? { packingCharge: Number(form.packingCharge) } : {}),
            ...(form.deliveryCharge != null ? { deliveryCharge: Number(form.deliveryCharge) } : {}),
            // OPEN1b: sent only when the server gave it.
            ...(form.openItemMaxPrice != null ? { openItemMaxPrice: Number(form.openItemMaxPrice) } : {})
        };
        if ('quickAmountsKg' in form || quickKgText.trim() !== '') body.quickAmountsKg = kgParsed.value;
        if ('quickAmountsLitre' in form || quickLitreText.trim() !== '') body.quickAmountsLitre = litreParsed.value;
        setBusy(true);
        const res = await fetch('/api/admin/settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!res.ok) {
            setErrors(await readErrors(res));
        } else {
            const updated = await res.json();
            setForm(updated);
            setQuickKgText(formatQuickAmounts(updated.quickAmountsKg));
            setQuickLitreText(formatQuickAmounts(updated.quickAmountsLitre));
            setErrors({});
            showToast(t('settings.saved'));
            // Tables came or went: the menu is built once at the start of the page.
            if (alone && updated.dineInEnabled !== hadTables.current) window.location.reload();
        }
        setBusy(false);
    };

    return (
        <main className="pos-page">
            <div className="pos-page-head">
                <h1>{t('settings.title')}</h1>
            </div>
            {loadState === 'loading' && <StateMessage kind="loading" />}
            {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
            {loadState === 'ready' && (
                <>
                    {!alone && <section className="pos-card p-3 d-flex flex-column gap-2">
                        <h2 className="h5 mb-0">{t('settings.outletTypeTitle')}</h2>
                        <p className="mb-0 fw-semibold" role="status">
                            {outletType ? t('settings.outletType', { name: outletTypeName(t, outletType.outletType, outletType.name) }) : t('settings.outletTypeUnknown')}
                        </p>
                        <p className="pos-hint mb-0">{t(groceryOnly ? 'settings.outletTypeHintShop' : 'settings.outletTypeHint')}</p>
                    </section>}
                    <form className="pos-card p-3 d-flex flex-column gap-3" noValidate onSubmit={save}>
                        {!groceryOnly && (<>
                        <h2 className="h5 mb-0">{t('settings.orderTypes')}</h2>
                        {has('tables') && checkbox('dineInEnabled', 'set-dinein', 'settings.dineInEnabled')}
                        {alone && <p className="pos-hint mb-0">{w('tablesHint')}</p>}
                        {checkbox('takeawayEnabled', 'set-takeaway', 'settings.takeawayEnabled')}
                        {/* DLV1a/DLV1b: off until the owner turns it on. */}
                        {checkbox('deliveryEnabled', 'set-delivery', 'settings.deliveryEnabled')}
                        {errors.ordertypes && <div className="invalid-feedback d-block">{errors.ordertypes}</div>}
                        <Field
                            id="set-default"
                            label={t('settings.defaultOrderType')}
                            error={errors.defaultordertype}
                        >
                            <select
                                id="set-default"
                                className="form-select"
                                value={form.defaultOrderType}
                                onChange={text('defaultOrderType')}
                            >
                                {has('tables') && <option value="DineIn">{t('pos.dineIn')}</option>}
                                <option value="Takeaway">{t('pos.takeaway')}</option>
                                {form.deliveryEnabled && <option value="Delivery">{t('pos.delivery')}</option>}
                            </select>
                        </Field>
                        {checkbox('takeawayNeedsName', 'set-needname', 'settings.takeawayNeedsName')}
                        {has('tables') && form.dineInEnabled && (
                            <Field id="set-guests" label={t('settings.askGuests')} hint={t('settings.askGuestsHint')} error={errors.askguests}>
                                <select id="set-guests" className="form-select" value={form.askGuests ?? 'off'} onChange={text('askGuests')}>
                                    <option value="off">{t('settings.askGuestsOff')}</option>
                                    <option value="optional">{t('settings.askGuestsOptional')}</option>
                                    <option value="required">{t('settings.askGuestsRequired')}</option>
                                </select>
                            </Field>
                        )}
                        {!form.simpleCounter && (
                            <div>
                                {checkbox('payFirst', 'set-payfirst', 'settings.payFirst')}
                                <div className="form-text">{t('settings.payFirstHint')}</div>
                            </div>
                        )}
                        </>)}
                        {!alone && checkbox('allowSupportAccess', 'set-support', 'settings.allowSupportAccess')}
                        <h2 className="h5 mb-0">{t(tokensOn ? 'settings.tokens' : 'settings.businessDay')}</h2>
                        {tokensOn && (
                            <>
                                <Field
                                    id="set-firsttoken"
                                    label={t('settings.firstToken')}
                                    error={errors.firsttoken}
                                >
                                    <input
                                        id="set-firsttoken"
                                        type="number"
                                        className="form-control"
                                        value={form.firstToken}
                                        onChange={text('firstToken')}
                                    />
                                </Field>
                                <Field
                                    id="set-token-sound"
                                    label={t('settings.tokenSound')}
                                    error={errors.tokensound}
                                >
                                    <select
                                        id="set-token-sound"
                                        className="form-select"
                                        value={form.tokenSound ?? 'voice'}
                                        onChange={text('tokenSound')}
                                    >
                                        <option value="off">{t('settings.tokenSoundOff')}</option>
                                        <option value="chime">{t('settings.tokenSoundChime')}</option>
                                        <option value="voice">{t('settings.tokenSoundVoice')}</option>
                                    </select>
                                </Field>
                                <Field
                                    id="set-ready-minutes"
                                    label={t('settings.readyTokenMinutes')}
                                    error={errors.readytokenminutes}
                                >
                                    <input
                                        id="set-ready-minutes"
                                        type="number"
                                        min="1"
                                        max="240"
                                        className="form-control"
                                        value={form.readyTokenMinutes ?? 15}
                                        onChange={text('readyTokenMinutes')}
                                    />
                                </Field>
                                <Field
                                    id="set-late-minutes"
                                    label={t('settings.lateAfterMinutes')}
                                    error={errors.lateafterminutes}
                                >
                                    <input
                                        id="set-late-minutes"
                                        type="number"
                                        min="1"
                                        max="120"
                                        className="form-control"
                                        value={form.lateAfterMinutes ?? 15}
                                        onChange={text('lateAfterMinutes')}
                                    />
                                </Field>
                                <Field
                                    id="set-token-voice-lang"
                                    label={t('settings.tokenVoiceLanguage')}
                                    error={errors.tokenvoicelanguage}
                                >
                                    <select
                                        id="set-token-voice-lang"
                                        className="form-select"
                                        value={form.tokenVoiceLanguage ?? 'en'}
                                        onChange={text('tokenVoiceLanguage')}
                                    >
                                        <option value="en">{t('billing.lang.en')}</option>
                                        <option value="hi">{t('billing.lang.hi')}</option>
                                        <option value="gu">{t('billing.lang.gu')}</option>
                                    </select>
                                </Field>
                            </>
                        )}
                        <Field
                            id="set-dayhour"
                            label={t('settings.businessDayStartHour')}
                            error={errors.businessdaystarthour}
                        >
                            <input
                                id="set-dayhour"
                                type="number"
                                className="form-control"
                                value={form.businessDayStartHour}
                                onChange={text('businessDayStartHour')}
                            />
                        </Field>
                        {!groceryOnly && (<>
                        <Field
                            id="set-maxqty"
                            label={t('settings.maxItemQuantity')}
                            error={errors.maxitemquantity}
                        >
                            <input
                                id="set-maxqty"
                                type="number"
                                className="form-control"
                                value={form.maxItemQuantity}
                                onChange={text('maxItemQuantity')}
                            />
                        </Field>
                        {form.packingCharge != null && (
                            <>
                                <Field id="set-packing-charge" label={t('settings.packingCharge')} error={errors.packingcharge}>
                                    <input id="set-packing-charge" type="number" min="0" max="500" step="0.5" className="form-control"
                                        value={form.packingCharge} onChange={text('packingCharge')} />
                                </Field>
                                <Field id="set-delivery-charge" label={t('settings.deliveryCharge')} error={errors.deliverycharge}>
                                    <input id="set-delivery-charge" type="number" min="0" max="1000" step="0.5" className="form-control"
                                        value={form.deliveryCharge ?? 0} onChange={text('deliveryCharge')} />
                                </Field>
                                <div className="form-text mb-3">{t('settings.chargesHelp')}</div>
                            </>
                        )}
                        {form.openItemMaxPrice != null && (
                            <>
                                <Field id="set-open-item-max" label={t('settings.openItemMax')} error={errors.openitemmaxprice}>
                                    <input id="set-open-item-max" type="number" min="1" max="100000" step="1" className="form-control"
                                        value={form.openItemMaxPrice} onChange={text('openItemMaxPrice')} />
                                </Field>
                                <div className="form-text mb-3">{t('settings.openItemHelp')}</div>
                            </>
                        )}
                        <Field
                            id="set-text-size"
                            label={t('settings.menuTextSize')}
                            hint={t('settings.menuTextSizeHint')}
                            error={errors.menutextsize}
                        >
                            <select
                                id="set-text-size"
                                className="form-select"
                                value={form.menuTextSize ?? 'normal'}
                                onChange={text('menuTextSize')}
                            >
                                <option value="small">{t('settings.textSmall')}</option>
                                <option value="normal">{t('settings.textNormal')}</option>
                                <option value="large">{t('settings.textLarge')}</option>
                            </select>
                        </Field>
                        <Field
                            id="set-touch-size"
                            label={t(has('kitchen-screen') ? 'settings.touchSize' : 'settings.touchSizeShop')}
                            hint={t(has('kitchen-screen') ? 'settings.touchSizeHint' : 'settings.touchSizeHintShop')}
                            error={errors.touchsize}
                        >
                            <select
                                id="set-touch-size"
                                className="form-select"
                                value={form.touchSize ?? 'normal'}
                                onChange={text('touchSize')}
                            >
                                <option value="normal">{t('settings.textNormal')}</option>
                                <option value="large">{t('settings.textLarge')}</option>
                            </select>
                        </Field>
                        <div className="pos-check">
                            <input
                                id="set-show-photos"
                                type="checkbox"
                                className="form-check-input"
                                checked={form.showPosPhotos ?? true}
                                onChange={check('showPosPhotos')}
                            />
                            <label htmlFor="set-show-photos" className="mb-0 fw-semibold">{t('settings.showPosPhotos')}</label>
                        </div>
                        <Field
                            id="set-quick-kg"
                            label={t('settings.quickAmountsKg')}
                            hint={t('settings.quickAmountsKgHint')}
                            error={errors.quickamountskg}
                        >
                            <input
                                id="set-quick-kg"
                                type="text"
                                className="form-control"
                                placeholder="250, 500, 1000"
                                value={quickKgText}
                                onChange={(e) => setQuickKgText(e.target.value)}
                            />
                        </Field>
                        <Field
                            id="set-quick-litre"
                            label={t('settings.quickAmountsLitre')}
                            hint={t('settings.quickAmountsLitreHint')}
                            error={errors.quickamountslitre}
                        >
                            <input
                                id="set-quick-litre"
                                type="text"
                                className="form-control"
                                placeholder="250, 500, 1000"
                                value={quickLitreText}
                                onChange={(e) => setQuickLitreText(e.target.value)}
                            />
                        </Field>
                        </>)}
                        {!alone && <Field
                            id="set-zone"
                            label={t('settings.timeZone')}
                            error={errors.timezone}
                        >
                            <select
                                id="set-zone"
                                className="form-select"
                                value={form.timeZone}
                                onChange={text('timeZone')}
                            >
                                {!TIME_ZONES.some(([id]) => id === form.timeZone) && <option value={form.timeZone}>{form.timeZone}</option>}
                                {TIME_ZONES.map(([id, label]) => <option key={id} value={id}>{label} – {id}</option>)}
                            </select>
                        </Field>}
                        {errors.general !== undefined && (
                            <p className="text-danger mb-0" role="alert">{errors.general || t('common.error')}</p>
                        )}
                        <button
                            type="submit"
                            className="btn btn-primary px-4 align-self-start"
                            disabled={busy}
                        >
                            {t('settings.save')}
                        </button>
                    </form>
                </>
            )}
        </main>
    );
}
