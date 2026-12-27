import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import StateMessage from '../ui/StateMessage';
import '../components/OrderHistory.css';
import './StaffPage.css';
import StaffPinDialog from './StaffPinDialog';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useCapabilities, useGroceryOnly } from '../CapabilityContext';
import ConnectDevice from './ConnectDevice';

const ROLES = ['admin', 'manager', 'cashier', 'waiter', 'kitchen'];
// GROCUI6 (22 Dec 2026): a grocery-only store has no captain and no kitchen (one it already has keeps the role).
const FOOD_ROLES = ['waiter', 'kitchen'];
const NEW_STAFF = { displayName: '', email: '', role: 'cashier', password: '', isDevice: false };

// Turns a ValidationProblem response into { field: message }.
async function readErrors(res) {
  try {
    const data = await res.json();
    if (data?.errors) {
      return Object.fromEntries(Object.entries(data.errors).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v.join(' ') : String(v)]));
    }
    return { general: data?.message || data?.title || '' };
  } catch {
    return { general: '' };
  }
}

function send(url, method, body) {
  return fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

function Field({ id, label, error, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className="form-label">{label}</label>
      {children}
      {hint && !error && <p className="pos-hint">{hint}</p>}
      {error && <div className="invalid-feedback d-block">{error}</div>}
    </div>
  );
}

export default function StaffPage() {
  const t = useT();
  const groceryOnly = useGroceryOnly();
  const { showToast } = useToast();
  const [staff, setStaff] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [mode, setMode] = useState(null); // 'add' | 'edit' | 'password'
  const [pinFor, setPinFor] = useState(null);
  const [current, setCurrent] = useState(null);
  const [form, setForm] = useState(NEW_STAFF);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const { has } = useCapabilities();
  const [pairOpen, setPairOpen] = useState(false);
  const [pairForm, setPairForm] = useState({ code: '', mode: 'new', name: '', deviceUserId: '' });
  const [pairError, setPairError] = useState(null);
  const [signOutFor, setSignOutFor] = useState(null);
  const pairLinkHandled = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/staff');
      if (!res.ok) throw new Error('load failed');
      setStaff(await res.json());
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const set = (field) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [field]: value, ...(field === 'isDevice' && value ? { role: 'kitchen' } : {}) }));
  };

  const isLockedUntil = (until) => !!until && Date.parse(until) > Date.now();

  const unlockStaff = async (member) => {
    setBusy(true);
    try {
      const res = await send(`/api/staff/${member.id}/unlock`, 'POST', {});
      if (!res.ok) {
        showToast((await readErrors(res)).general || t('common.error'), 'error');
        return;
      }
      showToast(t('staff.unlocked', { name: member.displayName }));
      load();
    } catch {
      showToast(t('pos.networkError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const open = (nextMode, member, values) => {
    setCurrent(member);
    setForm(values);
    setErrors({});
    setMode(nextMode);
  };
  const close = useCallback(() => setMode(null), []);

  // KDS1b: pair a kitchen screen (TV or tablet) with the 6-digit code it shows on /pair.
  const nextScreenName = (list) => {
    const names = new Set(list.map((s) => s.displayName));
    let n = 1;
    while (names.has(t('staff.defaultScreenName', { n }))) n += 1;
    return t('staff.defaultScreenName', { n });
  };

  const openPair = (code = '') => {
    const firstDevice = staff.find((s) => s.isDevice);
    setPairForm({ code, mode: 'new', name: nextScreenName(staff), deviceUserId: firstDevice?.id ?? '' });
    setPairError(null);
    setPairOpen(true);
  };

  // /admin/staff?pair=483920 (from the QR path) opens the dialog with the code filled in.
  useEffect(() => {
    if (loadState !== 'ready' || pairLinkHandled.current) return;
    pairLinkHandled.current = true;
    const code = new URLSearchParams(window.location.search).get('pair');
    if (code && has('kitchen-screen')) openPair(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadState]);

  const submitPair = async () => {
    if (!/^\d{6}$/.test(pairForm.code.replace(/\s/g, ''))) {
      setPairError(t('staff.pairCodeRequired'));
      return;
    }
    if (pairForm.mode === 'new' && !pairForm.name.trim()) {
      setPairError(t('staff.nameRequired'));
      return;
    }
    setBusy(true);
    try {
      const body = pairForm.mode === 'existing'
        ? { code: pairForm.code, deviceUserId: pairForm.deviceUserId }
        : { code: pairForm.code, name: pairForm.name.trim() };
      const res = await send('/api/staff/kitchen-pair', 'POST', body);
      if (!res.ok) {
        const e = await readErrors(res);
        setPairError(e.general || Object.values(e)[0] || t('common.error'));
        return;
      }
      setPairOpen(false);
      showToast(t('staff.pairDone'));
      load();
    } catch {
      setPairError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  const signOutScreen = async () => {
    const member = signOutFor;
    setSignOutFor(null);
    if (!member) return;
    setBusy(true);
    try {
      const res = await send(`/api/staff/${member.id}/sign-out-device`, 'POST', {});
      if (!res.ok) {
        showToast((await readErrors(res)).general || t('common.error'), 'error');
        return;
      }
      showToast(t('staff.signedOutScreen', { name: member.displayName }));
    } catch {
      showToast(t('pos.networkError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    const local = {};
    if (mode !== 'password' && !form.displayName?.trim()) local.displayname = t('staff.nameRequired');
    if (mode === 'add' && !form.email?.trim()) local.email = t('staff.emailRequired');
    if (mode !== 'edit' && !form.password) local.password = t('staff.passwordRequired');
    if (Object.keys(local).length > 0) {
      setErrors(local);
      return;
    }
    setBusy(true);
    try {
      let res;
      if (mode === 'add') {
        res = await send('/api/staff', 'POST', {
          displayName: form.displayName.trim(), email: form.email.trim(), role: form.role, password: form.password, isDevice: form.isDevice,
        });
      } else if (mode === 'edit') {
        res = await send(`/api/staff/${current.id}`, 'PUT', { displayName: form.displayName.trim(), role: form.role, isActive: form.isActive });
      } else {
        res = await send(`/api/staff/${current.id}/password`, 'POST', { password: form.password });
      }
      if (!res.ok) {
        setErrors(await readErrors(res));
        return;
      }
      showToast(t(mode === 'add' ? 'staff.added' : mode === 'edit' ? 'staff.saved' : 'staff.passwordChanged'));
      setMode(null);
      load();
    } catch {
      setErrors({ general: t('pos.networkError') });
    } finally {
      setBusy(false);
    }
  };

  const generalError = errors.general !== undefined ? (errors.general || t('common.error')) : null;
  const devices = staff.filter((s) => s.isDevice);
  const roleSelect = (disabled) => (
    <Field id="staff-role" label={t('staff.role')} error={errors.role}>
      <select id="staff-role" className={`form-select${errors.role ? ' is-invalid' : ''}`} value={form.role} onChange={set('role')} disabled={disabled}>
        {ROLES.filter((r) => !groceryOnly || !FOOD_ROLES.includes(r) || r === form.role).map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
      </select>
    </Field>
  );
  const nameField = (
    <Field id="staff-name" label={t('staff.name')} error={errors.displayname}>
      <input id="staff-name" className={`form-control${errors.displayname ? ' is-invalid' : ''}`} value={form.displayName} onChange={set('displayName')} maxLength={100} />
    </Field>
  );
  const passwordField = (label) => (
    <Field id="staff-password" label={label} error={errors.password} hint={t('staff.passwordHint')}>
      <input id="staff-password" type="password" autoComplete="new-password" className={`form-control${errors.password ? ' is-invalid' : ''}`}
        value={form.password} onChange={set('password')} />
    </Field>
  );

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('staff.title')}</h1>
        <div className="d-flex gap-2 flex-wrap">
          <ConnectDevice kitchen={has('kitchen-screen')} onTypeCode={() => openPair()} />
          {has('kitchen-screen') && (
            <button type="button" className="btn btn-outline-primary px-3" onClick={() => openPair()}>{t('staff.pairButton')}</button>
          )}
          <button type="button" className="btn btn-primary px-3" onClick={() => open('add', null, NEW_STAFF)}>{t('staff.add')}</button>
        </div>
      </div>

      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'ready' && staff.length === 0 && <StateMessage kind="empty" message={t('staff.empty')} />}
      {loadState === 'ready' && staff.length > 0 && (
        <div className="pos-card table-responsive pos-cards-wrap">
          <table className="table align-middle pos-cards-table">
            <thead>
              <tr>
                <th scope="col">{t('staff.name')}</th>
                <th scope="col">{t('staff.email')}</th>
                <th scope="col">{t('staff.role')}</th>
                <th scope="col">{t('staff.type')}</th>
                <th scope="col">{t('staff.status')}</th>
                <th scope="col" className="text-end">{t('staff.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}>
                  <td className="fw-semibold pos-cards-head-cell pos-wrap-cell">{s.displayName}</td>
                  <td className="pos-wrap-cell text-end text-md-start" data-label={t('staff.email')}>{s.email}</td>
                  <td data-label={t('staff.role')}>{s.role ? t(`role.${s.role}`) : ''}</td>
                  <td data-label={t('staff.type')}>{s.isDevice ? t('staff.deviceShort') : t('staff.person')}</td>
                  <td data-label={t('staff.status')}>
                    <span className={`pos-status ${s.isActive ? 'pos-status-active' : 'pos-status-inactive'}`}>
                      {s.isActive ? t('staff.active') : t('staff.inactive')}
                    </span>
                    {isLockedUntil(s.lockedUntil) && (
                      <span className="badge text-bg-warning ms-1">{t('staff.locked')}</span>
                    )}
                  </td>
                  <td className="pos-cards-actions-cell">
                    <div className="pos-staff-actions">
                      <button type="button" className="btn btn-outline-secondary btn-sm px-3"
                        onClick={() => open('edit', s, { displayName: s.displayName, role: s.role, isActive: s.isActive })}>
                        {t('staff.edit')}
                      </button>
                      <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => open('password', s, { password: '' })}>
                        {t('staff.resetPassword')}
                      </button>
                      {isLockedUntil(s.lockedUntil) && (
                        <button type="button" className="btn btn-outline-warning btn-sm px-3" onClick={() => unlockStaff(s)} disabled={busy}>
                          {t('staff.unlock')}
                        </button>
                      )}
                      {(s.role === 'manager' || s.role === 'admin') && !s.isDevice && (
                        <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => setPinFor(s)}>{t('staff.pinButton')}</button>
                      )}
                      {s.isDevice && (
                        <button type="button" className="btn btn-outline-danger btn-sm px-3" onClick={() => setSignOutFor(s)} disabled={busy}>
                          {t('staff.signOutScreen')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <FormDialog open={mode === 'add'} title={t('staff.addTitle')} submitLabel={t('staff.save')} busy={busy} error={generalError}
        onCancel={close} onSubmit={submit}>
        {nameField}
        <Field id="staff-email" label={t('staff.email')} error={errors.email}>
          <input id="staff-email" type="email" autoComplete="off" className={`form-control${errors.email ? ' is-invalid' : ''}`}
            value={form.email} onChange={set('email')} />
        </Field>
        {!groceryOnly && <div>
          <div className="pos-check">
            <input id="staff-device" type="checkbox" className="form-check-input" checked={!!form.isDevice} onChange={set('isDevice')} />
            <label htmlFor="staff-device" className="mb-0 fw-semibold">{t('staff.device')}</label>
          </div>
          <p className="pos-hint">{t('staff.deviceHint')}</p>
        </div>}
        {roleSelect(!!form.isDevice)}
        {passwordField(t('staff.password'))}
      </FormDialog>

      <FormDialog open={mode === 'edit'} title={t('staff.editTitle', { name: current?.displayName ?? '' })} submitLabel={t('staff.save')}
        busy={busy} error={generalError} onCancel={close} onSubmit={submit}>
        {nameField}
        {roleSelect(!!current?.isDevice)}
        <div className="pos-check">
          <input id="staff-active" type="checkbox" className="form-check-input" checked={!!form.isActive} onChange={set('isActive')} />
          <label htmlFor="staff-active" className="mb-0 fw-semibold">{t('staff.active')}</label>
        </div>
      </FormDialog>

      <FormDialog open={mode === 'password'} title={t('staff.passwordTitle', { name: current?.displayName ?? '' })} submitLabel={t('staff.save')}
        busy={busy} error={generalError} onCancel={close} onSubmit={submit}>
        {passwordField(t('staff.newPassword'))}
      </FormDialog>

      {pinFor && <StaffPinDialog staff={pinFor} onClose={() => setPinFor(null)} onSaved={load} />}

      <FormDialog open={pairOpen} title={t('staff.pairTitle')} submitLabel={t('staff.pairSubmit')} busy={busy} error={pairError}
        onCancel={() => setPairOpen(false)} onSubmit={submitPair}>
        <Field id="pair-code" label={t('staff.pairCode')} hint={t('staff.pairCodeHint')}>
          <input id="pair-code" className="form-control form-control-lg" inputMode="numeric" autoComplete="off" maxLength={9}
            value={pairForm.code} onChange={(e) => setPairForm((f) => ({ ...f, code: e.target.value }))} />
        </Field>
        <div>
          <div className="pos-check">
            <input id="pair-mode-new" type="radio" name="pair-mode" className="form-check-input" checked={pairForm.mode === 'new'}
              onChange={() => setPairForm((f) => ({ ...f, mode: 'new' }))} />
            <label htmlFor="pair-mode-new" className="mb-0">{t('staff.pairNew')}</label>
          </div>
          <div className="pos-check">
            <input id="pair-mode-existing" type="radio" name="pair-mode" className="form-check-input" checked={pairForm.mode === 'existing'}
              disabled={devices.length === 0} onChange={() => setPairForm((f) => ({ ...f, mode: 'existing', deviceUserId: f.deviceUserId || devices[0]?.id || '' }))} />
            <label htmlFor="pair-mode-existing" className="mb-0">{t('staff.pairExisting')}</label>
          </div>
        </div>
        {pairForm.mode === 'new' ? (
          <Field id="pair-name" label={t('staff.pairName')}>
            <input id="pair-name" className="form-control" maxLength={100} value={pairForm.name}
              onChange={(e) => setPairForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
        ) : (
          <Field id="pair-device" label={t('staff.pairWhich')}>
            <select id="pair-device" className="form-select" value={pairForm.deviceUserId}
              onChange={(e) => setPairForm((f) => ({ ...f, deviceUserId: e.target.value }))}>
              {devices.map((d) => <option key={d.id} value={d.id}>{d.displayName}</option>)}
            </select>
          </Field>
        )}
      </FormDialog>

      <ConfirmDialog open={!!signOutFor} title={t('staff.signOutScreenTitle', { name: signOutFor?.displayName ?? '' })}
        message={t('staff.signOutScreenText')} confirmLabel={t('staff.signOutConfirm')} danger
        onConfirm={signOutScreen} onCancel={() => setSignOutFor(null)} />
    </main>
  );
}
