import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import ConfirmDialog from '../ui/ConfirmDialog';
import Icon from '../ui/Icon';
import { readErrors, send } from '../ui/forms';
import { ruleText } from '../components/addOnRules';

// ADD1b (Mahesh, 10 Dec, seen in Petpooja): owner and manager make add-on groups once (Crust: choose 1, Toppings: up to 3)
// and tick them under Sizes & extras of every dish that uses them. Editing a group changes it for every dish.
const GROUPS_URL = '/api/admin/menu/addon-groups';
const MAX_PICK = 20;
const validPrice = (text) => /^\d+(\.\d{1,2})?$/.test(String(text).trim());
const wholeNumber = (text) => (/^\d{1,2}$/.test(String(text).trim()) ? Number(text) : null);
const sizeKey = (size) => String(size).trim().toLowerCase();

let lastKey = 0;
const newKey = () => {
  lastKey += 1;
  return `new-${lastKey}`;
};
const blankChoice = () => ({ key: newKey(), id: null, name: '', price: '0', isAvailable: true, sizes: {} });

// "Regular, Large, large" -> ['Regular', 'Large'] (empty and repeated names left out).
function sizeNames(text) {
  const seen = new Set();
  return String(text ?? '').split(',').map((s) => s.trim()).filter((s) => {
    if (s === '' || seen.has(sizeKey(s))) return false;
    seen.add(sizeKey(s));
    return true;
  });
}

function toForm(group) {
  if (!group) return { id: null, title: '', name: '', min: '0', max: '1', isAvailable: true, sizesText: '', choices: [blankChoice()] };
  const sizes = sizeNames(group.choices.flatMap((c) => (c.sizePrices ?? []).map((p) => p.size)).join(','));
  return {
    id: group.id, title: group.name, name: group.name, min: String(group.minChoices), max: String(group.maxChoices),
    isAvailable: group.isAvailable, sizesText: sizes.join(', '),
    choices: group.choices.map((c) => ({
      key: `id-${c.id}`, id: c.id, name: c.name, price: String(c.price), isAvailable: c.isAvailable,
      sizes: Object.fromEntries((c.sizePrices ?? []).map((p) => [sizeKey(p.size), String(p.price)])),
    })),
  };
}

const filledSizes = (choice, sizes) => sizes.filter((s) => String(choice.sizes[sizeKey(s)] ?? '').trim() !== '');

function toBody(form) {
  const sizes = sizeNames(form.sizesText);
  return {
    name: form.name.trim(), minChoices: Number(form.min), maxChoices: Number(form.max), isAvailable: form.isAvailable,
    choices: form.choices.map((c) => ({
      id: c.id, name: c.name.trim(), price: Number(c.price), isAvailable: c.isAvailable,
      sizePrices: filledSizes(c, sizes).map((s) => ({ size: s, price: Number(c.sizes[sizeKey(s)]) })),
    })),
  };
}

// The first problem of the form as an i18n key, or null (the server checks the same rules).
function problemOf(form) {
  if (form.name.trim() === '') return 'addon.needName';
  const min = wholeNumber(form.min);
  const max = wholeNumber(form.max);
  if (min === null || max === null || min > MAX_PICK || max < 1 || max > MAX_PICK || max < min) return 'addon.needMinMax';
  if (form.choices.length === 0 || form.choices.some((c) => c.name.trim() === '')) return 'addon.needChoice';
  const sizes = sizeNames(form.sizesText);
  const badPrice = (c) => !validPrice(c.price) || filledSizes(c, sizes).some((s) => !validPrice(c.sizes[sizeKey(s)]));
  return form.choices.some(badPrice) ? 'addon.needPrice' : null;
}

const detailOf = (t, g) => [ruleText(t, g), g.choices.map((c) => c.name).join(', '), t('addon.usedBy', { count: g.usedBy ?? 0 })].join(' · ');

function GroupEditor({ form, setForm, busy, error, onCancel, onSave }) {
  const t = useT();
  const sizes = sizeNames(form.sizesText);
  const set = (change) => setForm({ ...form, ...change });
  const setChoice = (index, change) => set({ choices: form.choices.map((c, n) => (n === index ? { ...c, ...change } : c)) });
  const setSizePrice = (index, size, value) => setChoice(index, { sizes: { ...form.choices[index].sizes, [sizeKey(size)]: value } });
  const title = form.id ? t('addon.editTitle', { name: form.title }) : t('addon.newTitle');

  return (
    <FormDialog open size="wide" title={title} submitLabel={t('staff.save')} busy={busy} error={error} onCancel={onCancel} onSubmit={onSave}>
      <div>
        <label htmlFor="addon-name" className="form-label">{t('addon.name')}</label>
        <input id="addon-name" className="form-control" maxLength={40} value={form.name} placeholder={t('addon.nameExample')}
          onChange={(e) => set({ name: e.target.value })} />
      </div>
      <div className="d-flex flex-wrap gap-3 align-items-end">
        <div>
          <label htmlFor="addon-min" className="form-label">{t('addon.min')}</label>
          <input id="addon-min" className="form-control" style={{ width: '7rem' }} inputMode="numeric" value={form.min}
            onChange={(e) => set({ min: e.target.value })} />
        </div>
        <div>
          <label htmlFor="addon-max" className="form-label">{t('addon.max')}</label>
          <input id="addon-max" className="form-control" style={{ width: '7rem' }} inputMode="numeric" value={form.max}
            onChange={(e) => set({ max: e.target.value })} />
        </div>
        <div className="form-check form-switch mb-2">
          <input className="form-check-input" type="checkbox" role="switch" id="addon-on" checked={form.isAvailable}
            onChange={() => set({ isAvailable: !form.isAvailable })} />
          <label className="form-check-label" htmlFor="addon-on">{t('addon.groupOn')}</label>
        </div>
      </div>
      <p className="pos-hint mb-0">{t('addon.minMaxHint')}</p>
      <div>
        <label htmlFor="addon-sizes" className="form-label">{t('addon.sizes')}</label>
        <input id="addon-sizes" className="form-control" maxLength={200} value={form.sizesText} placeholder={t('addon.sizesExample')}
          onChange={(e) => set({ sizesText: e.target.value })} />
        <p className="pos-hint mb-0">{t('addon.sizesHint')}</p>
      </div>
      <div role="group" aria-label={t('addon.choices')} className="d-flex flex-column gap-2">
        <div className="fw-semibold">{t('addon.choices')}</div>
        {form.choices.map((c, i) => (
          <div key={c.key} className="d-flex flex-wrap align-items-center gap-2">
            <input className="form-control w-auto flex-grow-1" maxLength={40} value={c.name} aria-label={t('addon.choiceName', { n: i + 1 })}
              placeholder={t('addon.choiceExample')} onChange={(e) => setChoice(i, { name: e.target.value })} />
            <input className="form-control" style={{ width: '6rem' }} inputMode="decimal" value={c.price}
              aria-label={t('addon.choicePrice', { n: i + 1 })} placeholder="0" onChange={(e) => setChoice(i, { price: e.target.value })} />
            {sizes.map((s) => (
              <input key={sizeKey(s)} className="form-control" style={{ width: '6rem' }} inputMode="decimal" value={c.sizes[sizeKey(s)] ?? ''}
                aria-label={t('addon.choiceSizePrice', { n: i + 1, size: s })} placeholder={s}
                onChange={(e) => setSizePrice(i, s, e.target.value)} />
            ))}
            <div className="form-check form-switch mb-0">
              <input className="form-check-input" type="checkbox" role="switch" id={`addon-choice-${c.key}`} checked={c.isAvailable}
                onChange={() => setChoice(i, { isAvailable: !c.isAvailable })} />
              <label className="form-check-label" htmlFor={`addon-choice-${c.key}`}>{t('menu.available')}</label>
            </div>
            <button type="button" className="btn btn-outline-danger btn-sm" aria-label={t('addon.choiceRemove', { n: i + 1 })}
              onClick={() => set({ choices: form.choices.filter((_, n) => n !== i) })}><Icon name="trash-can" /></button>
          </div>
        ))}
        <div>
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => set({ choices: [...form.choices, blankChoice()] })}>
            {t('addon.addChoice')}
          </button>
        </div>
      </div>
    </FormDialog>
  );
}

// Menu page: the list of add-on groups, + New group, Edit and Delete (asks first and says how many dishes use the group).
export default function AddOnGroupsDialog({ open, onClose }) {
  const t = useT();
  const { showToast } = useToast();
  const [groups, setGroups] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(async () => {
    try {
      const res = await fetch(GROUPS_URL);
      if (!res.ok) throw new Error('load');
      const data = await res.json();
      setGroups(Array.isArray(data) ? data : []);
      setLoadError(null);
    } catch {
      setLoadError(tRef.current('common.error'));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setForm(null);
      setError(null);
      setDeleting(null);
      setLoaded(false);
      load();
    }
  }, [open, load]);

  if (!open) return null;

  const edit = (group) => {
    setError(null);
    setForm(toForm(group));
  };

  const save = async () => {
    const problem = problemOf(form);
    if (problem) {
      setError(t(problem));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await send(form.id ? `${GROUPS_URL}/${form.id}` : GROUPS_URL, form.id ? 'PUT' : 'POST', toBody(form));
      if (res.ok) {
        showToast(t('addon.saved', { name: form.name.trim() }));
        setForm(null);
        await load();
      } else {
        const errors = await readErrors(res);
        setError([errors.name, errors.minchoices, errors.maxchoices, errors.choices, errors.general].filter(Boolean).join(' ') || t('common.error'));
      }
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const group = deleting;
    setDeleting(null);
    try {
      const res = await send(`${GROUPS_URL}/${group.id}`, 'DELETE');
      if (!res.ok) throw new Error('delete');
      showToast(t('addon.deleted', { name: group.name }));
      await load();
    } catch {
      showToast(t('common.error'), 'error');
    }
  };

  if (form) {
    return (
      <GroupEditor form={form} setForm={setForm} busy={busy} error={error} onSave={save}
        onCancel={() => { setForm(null); setError(null); }} />
    );
  }

  const deleteTitle = deleting ? t('addon.deleteTitle', { name: deleting.name }) : '';
  const deleteMessage = deleting?.usedBy > 0 ? t('addon.deleteUsed', { count: deleting.usedBy }) : t('addon.deleteUnused');

  return (
    <>
      <FormDialog open size="wide" hideCancel title={t('addon.title')} submitLabel={t('addon.new')} error={loadError}
        onCancel={() => { if (!deleting) onClose(); }} onSubmit={() => edit(null)}>
        {loaded && !loadError && groups.length === 0 && <p className="pos-hint mb-0">{t('addon.none')}</p>}
        {groups.length > 0 && (
          <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
            {groups.map((g) => (
              <li key={g.id} className="d-flex flex-wrap align-items-center justify-content-between gap-2 border-bottom pb-2">
                <div>
                  <div className="fw-semibold">{g.isAvailable ? g.name : t('addon.off', { name: g.name })}</div>
                  <div className="small text-body-secondary">{detailOf(t, g)}</div>
                </div>
                <div className="d-flex gap-2">
                  <button type="button" className="btn btn-outline-secondary btn-sm px-3" aria-label={t('addon.edit', { name: g.name })}
                    onClick={() => edit(g)}>{t('menu.edit')}</button>
                  <button type="button" className="btn btn-outline-danger btn-sm" aria-label={t('addon.delete', { name: g.name })}
                    onClick={() => setDeleting(g)}><Icon name="trash-can" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </FormDialog>
      <ConfirmDialog open={deleting !== null} danger title={deleteTitle} message={deleteMessage} confirmLabel={t('addon.deleteConfirm')}
        onCancel={() => setDeleting(null)} onConfirm={remove} />
    </>
  );
}
