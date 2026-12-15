import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import Icon from '../ui/Icon';

const blank = { id: null, name: '', sortOrder: 0, isActive: true, categoryIds: [], isDefault: false };

async function send(url, method, body) {
  return fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
}

// MENU2b (Mahesh, 13 Dec 2026): menus of the outlet (Lunch, Bar, Party), each a set of categories. Owner and manager
// add, rename, order, turn off and delete them, and choose the one QR guests see. Deleting keeps categories and dishes.
export default function MenusSection({ categories }) {
  const t = useT();
  const { showToast } = useToast();
  const [menus, setMenus] = useState([]);
  const [defaultId, setDefaultId] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/menus').catch(() => null);
    if (!res?.ok) return;
    const data = await res.json();
    setMenus(data.menus ?? []);
    setDefaultId(data.defaultMenuId ?? null);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const open = (menu) => {
    setError('');
    setForm(menu ? { ...menu, categoryIds: [...(menu.categoryIds ?? [])], isDefault: menu.id === defaultId } : { ...blank, sortOrder: menus.length + 1 });
  };

  const tick = (id) => setForm((f) => ({
    ...f, categoryIds: f.categoryIds.includes(id) ? f.categoryIds.filter((x) => x !== id) : [...f.categoryIds, id],
  }));

  const firstError = async (res) => {
    const body = await res?.json().catch(() => null);
    const list = body?.errors ? Object.values(body.errors).flat() : [];
    return list[0] || body?.message || t('common.error');
  };

  const save = async () => {
    setBusy(true);
    setError('');
    const body = { name: form.name.trim(), sortOrder: Number(form.sortOrder) || 0, isActive: form.isActive, categoryIds: form.categoryIds };
    const res = await send(form.id ? `/api/admin/menus/${form.id}` : '/api/admin/menus', form.id ? 'PUT' : 'POST', body).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      setError(await firstError(res));
      return;
    }
    const saved = await res.json();
    const wasDefault = form.id != null && form.id === defaultId;
    if (form.isDefault !== wasDefault && (form.isActive || !form.isDefault)) {
      await send('/api/admin/menus/default', 'PUT', { menuId: form.isDefault ? saved.id : null }).catch(() => null);
    }
    setBusy(false);
    setForm(null);
    showToast(t('menus.saved', { name: saved.name }));
    load();
  };

  const remove = async () => {
    setBusy(true);
    const res = await send(`/api/admin/menus/${form.id}`, 'DELETE').catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError(await firstError(res));
      return;
    }
    showToast(t('menus.deleted', { name: form.name }));
    setForm(null);
    load();
  };

  const chip = (m) => {
    if (!m.isActive) return t('menus.off', { name: m.name });
    return m.id === defaultId ? t('menus.defaultTag', { name: m.name }) : m.name;
  };

  return (
    <section className="pos-card pos-menu-cats" aria-labelledby="menu-cards-title">
      <div className="d-flex justify-content-between align-items-center gap-2">
        <h2 id="menu-cards-title" className="h5 mb-0"><Icon name="book-open" className="me-1" />{t('menus.title')}</h2>
        <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => open(null)}>{t('menus.add')}</button>
      </div>
      <p className="pos-hint mb-0">{t('menus.hint')}</p>
      {menus.length === 0 ? <p className="pos-hint mb-0">{t('menus.none')}</p> : (
        <div className="pos-menu-cat-list">
          {menus.map((m) => (
            <button key={m.id} type="button" className="pos-chip" onClick={() => open(m)} aria-label={t('menus.edit', { name: m.name })}>{chip(m)}</button>
          ))}
        </div>
      )}

      <FormDialog open={form != null} title={form?.id ? t('menus.edit', { name: form?.name ?? '' }) : t('menus.new')} busy={busy} error={error}
        submitLabel={t('menus.save')} onCancel={() => setForm(null)} onSubmit={save}>
        {form && (
          <>
            <div>
              <label htmlFor="menu-card-name" className="form-label">{t('menus.name')}</label>
              <input id="menu-card-name" className="form-control" maxLength={40} value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="menu-card-sort" className="form-label">{t('menus.sort')}</label>
              <input id="menu-card-sort" type="number" className="form-control" value={form.sortOrder}
                onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))} />
            </div>
            <div className="form-check">
              <input id="menu-card-on" type="checkbox" className="form-check-input" checked={form.isActive}
                onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />
              <label htmlFor="menu-card-on" className="form-check-label">{t('menus.on')}</label>
            </div>
            <div className="form-check">
              <input id="menu-card-default" type="checkbox" className="form-check-input" checked={form.isDefault} disabled={!form.isActive}
                onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))} />
              <label htmlFor="menu-card-default" className="form-check-label">{t('menus.default')}</label>
            </div>
            <fieldset>
              <legend className="form-label">{t('menus.categories')}</legend>
              {(categories ?? []).map((c) => (
                <div key={c.id} className="form-check">
                  <input id={`menu-card-cat-${c.id}`} type="checkbox" className="form-check-input" checked={form.categoryIds.includes(c.id)} onChange={() => tick(c.id)} />
                  <label htmlFor={`menu-card-cat-${c.id}`} className="form-check-label">{c.name}</label>
                </div>
              ))}
            </fieldset>
            {form.id && (
              <button type="button" className="btn btn-outline-danger btn-sm align-self-start" disabled={busy} onClick={remove}>
                <Icon name="trash-can" className="me-1" />{t('menus.delete')}
              </button>
            )}
          </>
        )}
      </FormDialog>
    </section>
  );
}
