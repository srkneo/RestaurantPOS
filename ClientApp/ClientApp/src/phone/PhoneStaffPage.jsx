import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { Field } from '../ui/forms';
import FormDialog from '../ui/FormDialog';
import StateMessage from '../ui/StateMessage';
import { useToast } from '../ui/ToastContext';
import { isPin, proofOf } from './pin';
import { ROLES } from './staff';
import { usePhoneWords } from './words';

// OFFA17: Admin, Staff in the offline app. Nobody has an email or a password here: a name, the work and a PIN.
const HINT = { admin: 'staffAdmin', manager: 'staffManager', cashier: 'staffCashier', waiter: 'staffWaiter' };
const NEW = { id: null, name: '', role: 'cashier', isActive: true, pin: '' };

export default function PhoneStaffPage() {
  const t = useT();
  const w = usePhoneWords();
  const { showToast } = useToast();
  const [people, setPeople] = useState(null);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetch('/api/phone/staff').then((res) => res.json()).then(setPeople), []);
  useEffect(() => { load(); }, [load]);
  const open = (person) => { setErrors({}); setForm({ ...person, pin: '' }); };
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    if ((form.pin || !form.id) && !isPin(form.pin)) { setErrors({ pin: w('staffPinHint') }); return; }
    setBusy(true);
    try {
      const { salt } = await (await fetch('/api/phone')).json();
      const body = { name: form.name, role: form.role, isActive: form.isActive, ...(form.pin && { salt, proof: await proofOf(form.pin, salt) }) };
      const res = await fetch(`/api/phone/staff${form.id ? `/${form.id}` : ''}`, { method: form.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const answer = await res.json();
      if (!res.ok) { setErrors(answer.errors ? Object.fromEntries(Object.entries(answer.errors).map(([key, list]) => [key, list[0]])) : { all: answer.message }); return; }
      setForm(null);
      showToast(w('staffSaved', { name: answer.name }));
      load();
    } catch {
      setErrors({ all: w('failed') });
    } finally {
      setBusy(false);
    }
  };

  if (!people) return <StateMessage kind="loading" />;
  return (
    <main className="container py-3 d-flex flex-column gap-3" style={{ maxWidth: 720 }}>
      <div className="d-flex justify-content-between align-items-center gap-2">
        <h1 className="h3 mb-0">{w('staff')}</h1>
        <button type="button" className="btn btn-primary px-3" onClick={() => open(NEW)}>{w('staffAdd')}</button>
      </div>
      <p className="mb-0">{w('staffHint')}</p>
      <p className="mb-0">{w('staffChange')}</p>
      {people.length === 0 && <p className="pos-card p-3 mb-0">{w('staffNone')}</p>}
      {people.map((p) => (
        <section key={p.id} className="pos-card p-3 d-flex justify-content-between align-items-center gap-2" aria-label={p.name}>
          <div className="text-break"><strong>{p.name}</strong><span className="d-block text-body-secondary">{p.isActive ? t(`role.${p.role}`) : w('staffLeft')}</span></div>
          <button type="button" className="btn btn-outline-secondary px-3" onClick={() => open(p)}>{w('staffEdit')}</button>
        </section>
      ))}
      {people.length > 0 && <p className="alert alert-warning mb-0">{w('staffLock')}</p>}
      <FormDialog open={!!form} title={form?.id ? form.name : w('staffAdd')} submitLabel={t('staff.save')} busy={busy} error={errors.all} onCancel={() => setForm(null)} onSubmit={save}>
        {form && (
          <>
            <Field id="person-name" label={w('staffName')} error={errors.name}>
              <input id="person-name" className="form-control" maxLength={100} autoComplete="off" value={form.name} onChange={(e) => set('name')(e.target.value)} />
            </Field>
            <Field id="person-role" label={w('staffWork')} hint={w(HINT[form.role])} error={errors.role}>
              <select id="person-role" className="form-select" value={form.role} onChange={(e) => set('role')(e.target.value)}>
                {[...ROLES].reverse().map((role) => <option key={role} value={role}>{t(`role.${role}`)}</option>)}
              </select>
            </Field>
            <Field id="person-pin" label={w(form.id ? 'staffNewPin' : 'staffPin')} hint={w('staffPinHint')} error={errors.pin}>
              <input id="person-pin" className="form-control" inputMode="numeric" autoComplete="off" maxLength={6} value={form.pin} onChange={(e) => set('pin')(e.target.value.replace(/\D/g, ''))} />
            </Field>
            {form.id && (
              <div className="form-check form-switch"><input id="person-active" type="checkbox" role="switch" className="form-check-input" checked={form.isActive} onChange={(e) => set('isActive')(e.target.checked)} /><label className="form-check-label" htmlFor="person-active">{w('staffActive')}</label></div>
            )}
          </>
        )}
      </FormDialog>
    </main>
  );
}
