import React, { useCallback, useEffect, useRef, useState } from 'react';
import CloudMenuBanner from './CloudMenuBanner';
import { Link } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import Icon from '../ui/Icon';
import ConfirmDialog from '../ui/ConfirmDialog';
import MenuOptionsDialog from './MenuOptionsDialog';
import ComboDialog from './ComboDialog';
import AddOnGroupsDialog from './AddOnGroupsDialog';
import RecipeDialog from './RecipeDialog';
import StockLinkDialog from './StockLinkDialog';
import MenusSection from './MenusSection';
import PhotoSearchDialog from './PhotoSearchDialog';
import PendingPhotoPreview from './PendingPhotoPreview';
import { resizePhotoToJpeg, checkPhotoFile, pickPhotoFromTransfer } from './menuPhoto';
import { useCapabilities } from '../CapabilityContext';
import FormDialog from '../ui/FormDialog';
import RowMenu from '../ui/RowMenu';
import StateMessage from '../ui/StateMessage';
import Pager, { usePaged } from '../ui/Pager';
import { VegMark } from '../components/POSMenu';
import { formatMoney } from '../ui/format';
import { onPhoneAlone } from '../phone/where';
import '../components/OrderHistory.css';
import './StaffPage.css';
import './MenuPage.css';

const GST_RATES = [0, 5, 12, 18, 28];
const API = '/api/admin/menu';
// OFFA7d: smaller in the phone, because every photo is also in each backup.
const ON_PHONE = { side: 400, quality: 0.7 };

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
  return fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
}

function Field({ id, label, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="form-label">{label}</label>
      {children}
      {error && <div className="invalid-feedback d-block">{error}</div>}
    </div>
  );
}

// Owner and manager page: categories, items, prices, GST rate, veg mark, sold out.
export default function MenuPage() {
  const auth = useAuth();
  const roles = auth?.user?.roles ?? [];
  const canStar = !auth?.user || roles.includes('admin') || roles.includes('manager');
  const t = useT();
  const { showToast } = useToast();
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [dialog, setDialog] = useState(null); // 'item' | 'category'
  const [current, setCurrent] = useState(null);
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [optionsFor, setOptionsFor] = useState(null);
  const [stations, setStations] = useState([]);
  const [comboFor, setComboFor] = useState(null);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [recipeFor, setRecipeFor] = useState(null);
  const [stockLinkFor, setStockLinkFor] = useState(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [pendingPhotoFile, setPendingPhotoFile] = useState(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState(null);
  const [photoSearchOpen, setPhotoSearchOpen] = useState(false);
  const [photoSearchAvailable, setPhotoSearchAvailable] = useState(onPhoneAlone() ? false : null);
  const [photoDragOver, setPhotoDragOver] = useState(false);
  // ST5c: Sell from stock only for a business with the stock feature (C8 list; without the list everything shows).
  const { has } = useCapabilities();
  const alone = onPhoneAlone(); // parity.json says which part brings the hidden ones to the offline app
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all'); // 'all' | 'soldout' | category id
  const [numbering, setNumbering] = useState(false); // SC1: numbering button busy
  const [newDishTaxRate, setNewDishTaxRate] = useState(null); // GST1a3b: '18' at specified premises, read once

  const load = useCallback(async () => {
    try {
      const [catRes, itemRes] = await Promise.all([fetch(`${API}/categories`), fetch(`${API}/items`)]);
      if (!catRes.ok || !itemRes.ok) throw new Error('load failed');
      setCategories(await catRes.json());
      setItems(await itemRes.json());
      // Kitchen stations are optional: the menu still works if they cannot be loaded.
      const stationRes = await fetch(`${API}/stations`).catch(() => null);
      setStations(stationRes?.ok ? await stationRes.json() : []);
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
    setForm((f) => ({ ...f, [field]: value }));
  };

  const openItem = (item) => {
    setCurrent(item);
    setErrors({});
    setPendingPhotoFile(null);
    setPendingPreviewUrl((prev) => {
      if (prev && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(prev);
      return null;
    });
    setPhotoSearchOpen(false);
    setForm(item
      ? { name: item.name, categoryId: String(item.categoryId ?? ''), price: String(item.price), taxRate: String(item.taxRate), description: item.description ?? '', isVeg: item.isVeg, isAvailable: item.isAvailable, sortOrder: String(item.sortOrder), stationId: String(item.stationId ?? ''), sellUnit: item.sellUnit ?? 'piece', shortCode: item.shortCode ?? '', outsideGst: !!item.outsideGst, buyOneGetOne: !!item.buyOneGetOne }
      : { name: '', categoryId: String(categories[0]?.id ?? ''), price: '', taxRate: newDishTaxRate ?? '5', description: '', isVeg: true, isAvailable: true, sortOrder: '0', stationId: '', sellUnit: 'piece', shortCode: '', outsideGst: false, buyOneGetOne: false });
    setDialog('item');
    // GST1a3b: a specified premises outlet (hotel room above Rs 7,500 a day) starts new dishes at 18% GST.
    if (!item && newDishTaxRate === null) {
      fetch('/api/admin/billing-settings')
        .then(async (r) => {
          const data = r?.ok ? await r.json().catch(() => null) : null;
          const rate = data && !Array.isArray(data) && data.taxMode === 'Regular' && data.specifiedPremises === true ? '18' : '5';
          setNewDishTaxRate(rate);
          if (rate !== '5') setForm((f) => (f.name === '' && f.price === '' && f.taxRate === '5' ? { ...f, taxRate: rate } : f));
        })
        .catch(() => setNewDishTaxRate('5'));
    }
    if (photoSearchAvailable === null) {
      fetch(`${API}/photo-search?q=a`)
        .then(async (r) => {
          if (r.status === 409) {
            const d = await r.json().catch(() => null);
            if (d?.code === 'photos-not-set-up') setPhotoSearchAvailable(false);
          } else {
            setPhotoSearchAvailable(true);
          }
        })
        .catch(() => {});
    }
  };

  const openCategory = (category) => {
    setCurrent(category);
    setErrors({});
    setForm({
      name: category?.name ?? '', sortOrder: String(category?.sortOrder ?? categories.length + 1),
      availableFrom: category?.availableFrom ?? '', availableTo: category?.availableTo ?? '',
    });
    setDialog('category');
  };

  const openStation = (station) => {
    setCurrent(station);
    setErrors({});
    setForm({ name: station?.name ?? '', sortOrder: String(station?.sortOrder ?? stations.length + 1), isActive: station?.isActive ?? true });
    setDialog('station');
  };

  const close = useCallback(() => {
    setPhotoSearchOpen(false);
    setPendingPhotoFile(null);
    setPendingPreviewUrl((prev) => {
      if (prev && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(prev);
      return null;
    });
    setDialog(null);
  }, []);

  const uploadPhotoFile = async (itemId, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return fetch(`${API}/items/${itemId}/photo`, { method: 'PUT', body: fd });
  };

  // IMG1g: the file picker, paste (Ctrl+V) and drag and drop all go through the same checks and the same 600x600 JPEG re-encode.
  const acceptPhotoFile = async (picked) => {
    const bad = checkPhotoFile(picked);
    if (bad) {
      setErrors((prev) => ({ ...prev, general: t(`menu.photo.${bad}`) }));
      return;
    }
    setPhotoBusy(true);
    setErrors((prev) => ({ ...prev, general: undefined }));
    try {
      const prepared = await resizePhotoToJpeg(picked, alone ? ON_PHONE : undefined);
      if (current) {
        const res = await uploadPhotoFile(current.id, prepared);
        if (!res.ok) {
          setErrors(await readErrors(res));
          return;
        }
        const data = await res.json().catch(() => ({}));
        const patch = { photoVersion: data.photoVersion ?? Date.now(), photoCredit: null, photoCreditUrl: null };
        setCurrent((c) => (c && c.id === current.id ? { ...c, ...patch } : c));
        setItems((list) => list.map((it) => (it.id === current.id ? { ...it, ...patch } : it)));
      } else {
        setPendingPhotoFile(prepared);
        const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(prepared) : 'preview://pending';
        setPendingPreviewUrl((prev) => {
          if (prev && prev.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(prev);
          return url;
        });
      }
    } catch (err) {
      setErrors({ general: err?.code === 'badSize' ? t('menu.photo.badSize') : t('pos.networkError') });
    } finally {
      setPhotoBusy(false);
    }
  };
  const acceptPhotoRef = useRef(acceptPhotoFile);
  acceptPhotoRef.current = acceptPhotoFile;

  const handlePhotoSelect = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    await acceptPhotoRef.current(picked);
  };

  const showPhotoProblem = (key) => setErrors((prev) => ({ ...prev, general: t(`menu.photo.${key}`) }));

  // Paste anywhere in the open item dialog. Plain text is left alone, so pasting into Name or Description still works.
  useEffect(() => {
    if (dialog !== 'item' || photoSearchOpen) return undefined;
    const onPaste = (e) => {
      const picked = pickPhotoFromTransfer(e.clipboardData);
      const target = e.target;
      const editable = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (picked.file) {
        e.preventDefault();
        acceptPhotoRef.current(picked.file);
      } else if (picked.error === 'onlyImages') {
        e.preventDefault();
        showPhotoProblem('onlyImages');
      } else if (picked.error === 'noLinks' && !editable) {
        showPhotoProblem('noLinks');
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog, photoSearchOpen]);

  const onPhotoDragOver = (e) => {
    e.preventDefault();
    if (!photoBusy) setPhotoDragOver(true);
  };
  const onPhotoDragLeave = () => setPhotoDragOver(false);
  const onPhotoDrop = (e) => {
    e.preventDefault();
    setPhotoDragOver(false);
    if (photoBusy) return;
    const picked = pickPhotoFromTransfer(e.dataTransfer);
    if (picked.file) acceptPhotoRef.current(picked.file);
    else showPhotoProblem(picked.error ?? 'onlyImages');
  };

  const handleRemovePhoto = async () => {
    if (!current) {
      setPendingPhotoFile(null);
      setPendingPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    setPhotoBusy(true);
    try {
      const res = await send(`${API}/items/${current.id}/photo`, 'DELETE');
      if (!res.ok) {
        setErrors(await readErrors(res));
        return;
      }
      const patch = { photoVersion: null, photoCredit: null, photoCreditUrl: null };
      setCurrent((c) => (c && c.id === current.id ? { ...c, ...patch } : c));
      setItems((list) => list.map((it) => (it.id === current.id ? { ...it, ...patch } : it)));
    } catch {
      setErrors({ general: t('pos.networkError') });
    } finally {
      setPhotoBusy(false);
    }
  };

  const save = async () => {
    const local = {};
    if (!form.name?.trim()) local.name = t('menu.nameRequired');
    if (dialog === 'item') {
      if (form.price === '' || Number.isNaN(Number(form.price)) || Number(form.price) < 0) local.price = t('menu.priceInvalid');
      if (!form.categoryId) local.categoryid = t('menu.categoryRequired');
    }
    if (Object.keys(local).length > 0) {
      setErrors(local);
      return;
    }
    setBusy(true);
    try {
      let res;
      if (dialog === 'item') {
        const body = {
          name: form.name.trim(), price: Number(form.price), categoryId: Number(form.categoryId), description: form.description.trim() || null,
          isVeg: form.isVeg, isAvailable: form.isAvailable, taxRate: Number(form.taxRate), sortOrder: Number(form.sortOrder) || 0,
          stationId: form.stationId ? Number(form.stationId) : null,
          sellUnit: form.sellUnit || 'piece',
          shortCode: (form.shortCode ?? '').trim(),
          // GST1a3b: sent when ticked, or when the tick is taken off a dish outside GST (left out = keep).
          ...(form.outsideGst || current?.outsideGst ? { outsideGst: !!form.outsideGst } : {}),
          // BOGO1b: sent when ticked, or when the tick is taken off a marked dish (left out = keep).
          ...(form.buyOneGetOne || current?.buyOneGetOne ? { buyOneGetOne: !!form.buyOneGetOne } : {}),
        };
        res = current ? await send(`${API}/items/${current.id}`, 'PUT', body) : await send(`${API}/items`, 'POST', body);
      } else if (dialog === 'station') {
        const body = { name: form.name.trim(), sortOrder: Number(form.sortOrder) || 0, isActive: !!form.isActive };
        res = current ? await send(`${API}/stations/${current.id}`, 'PUT', body) : await send(`${API}/stations`, 'POST', body);
      } else {
        const body = {
          name: form.name.trim(), sortOrder: Number(form.sortOrder) || 0, isActive: true,
          availableFrom: form.availableFrom || null, availableTo: form.availableTo || null,
        };
        res = current ? await send(`${API}/categories/${current.id}`, 'PUT', body) : await send(`${API}/categories`, 'POST', body);
      }
      if (!res.ok) {
        setErrors(await readErrors(res));
        return;
      }
      if (dialog === 'item' && !current && pendingPhotoFile) {
        const created = await res.json().catch(() => null);
        if (created?.id) {
          await uploadPhotoFile(created.id, pendingPhotoFile).catch(() => null);
        }
      }
      showToast(t('menu.saved'));
      close();
      load();
    } catch {
      setErrors({ general: t('pos.networkError') });
    } finally {
      setBusy(false);
    }
  };

  // SC1: owner/manager numbers the dishes without a short code (never changes an existing code).
  const numberCodes = async () => {
    setNumbering(true);
    try {
      const res = await send(`${API}/items/short-codes/number`, 'POST');
      if (!res.ok) throw new Error('failed');
      const data = await res.json();
      showToast(t('menu.shortCode.numbered', { count: data.numbered }));
      load();
    } catch {
      showToast(t('common.error'), 'error');
    } finally {
      setNumbering(false);
    }
  };

  const toggleAvailable = async (item) => {
    const next = !item.isAvailable;
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, isAvailable: next } : i)));
    try {
      const res = await send(`${API}/items/${item.id}/availability`, 'PUT', { isAvailable: next });
      if (!res.ok) throw new Error('failed');
      showToast(t('menu.availabilityChanged', { name: item.name, state: next ? t('menu.available') : t('menu.soldOut') }));
    } catch {
      setItems((list) => list.map((i) => (i.id === item.id ? { ...i, isAvailable: item.isAvailable } : i)));
      showToast(t('common.error'), 'error');
    }
  };

  const toggleFavorite = async (item) => {
    const next = !item.isFavorite;
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, isFavorite: next } : i)));
    try {
      const res = await send(`${API}/items/${item.id}/favorite`, 'PUT', { isFavorite: next });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setItems((list) => list.map((i) => (i.id === item.id ? { ...i, isFavorite: item.isFavorite } : i)));
        showToast(data?.message || t('common.error'), 'error');
      }
    } catch {
      setItems((list) => list.map((i) => (i.id === item.id ? { ...i, isFavorite: item.isFavorite } : i)));
      showToast(t('common.error'), 'error');
    }
  };

  const confirmDelete = async () => {
    const item = deleting;
    setDeleting(null);
    const res = await send(`${API}/items/${item.id}`, 'DELETE').catch(() => null);
    if (res?.ok) {
      showToast(t('menu.deleted', { name: item.name }));
      load();
    } else {
      showToast(t('common.error'), 'error');
    }
  };

  const generalError = errors.general !== undefined ? (errors.general || t('common.error')) : null;

  // Search by name; show one category or only sold-out items.
  const query = search.trim().toLowerCase();
  const shownItems = items.filter((item) => (!query || item.name.toLowerCase().includes(query))
    && (categoryFilter === 'all'
      || (categoryFilter === 'soldout' ? !item.isAvailable : String(item.categoryId) === categoryFilter)));
  const { page, pageCount, pageItems, setPage, total } = usePaged(shownItems, 100);

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('menu.title')}</h1>
        <div className="d-flex flex-wrap gap-2">
          {!alone && <Link className="btn btn-outline-primary px-3" to="/admin/menu/scan">{t('menu.scan')}</Link>}
          <button type="button" className="btn btn-primary px-3" disabled={categories.length === 0} onClick={() => openItem(null)}>{t('menu.addItem')}</button>
        </div>
      </div>
      <CloudMenuBanner onSynced={load} />

      {loadState === 'loading' && <StateMessage kind="loading" />}
      {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
      {loadState === 'ready' && (
        <>
          <section className="pos-card pos-menu-cats" aria-labelledby="menu-cats-title">
            <div className="d-flex justify-content-between align-items-center gap-2">
              <h2 id="menu-cats-title" className="h5 mb-0">{t('menu.categories')}</h2>
              <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => openCategory(null)}>{t('menu.addCategory')}</button>
            </div>
            {categories.length === 0 ? (
              <p className="pos-hint mb-0">{t('menu.noCategories')}</p>
            ) : (
              <div className="pos-menu-cat-list">
                {categories.map((c) => (
                  <button key={c.id} type="button" className="pos-chip" onClick={() => openCategory(c)} aria-label={t('menu.editItem', { name: c.name })}>
                    {c.availableFrom && c.availableTo ? t('menu.categoryHours', { name: c.name, from: c.availableFrom, to: c.availableTo }) : c.name}
                  </button>
                ))}
              </div>
            )}
          </section>

          {!alone && <MenusSection categories={categories} />}

          {!alone && <section className="pos-card pos-menu-cats" aria-labelledby="menu-stations-title">
            <div className="d-flex justify-content-between align-items-center gap-2">
              <h2 id="menu-stations-title" className="h5 mb-0">{t('menu.stations')}</h2>
              <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => openStation(null)}>{t('menu.addStation')}</button>
            </div>
            <p className="pos-hint mb-0">{t('menu.stationsHint')}</p>
            {stations.length > 0 && (
              <div className="pos-menu-cat-list">
                {stations.map((s) => (
                  <button key={s.id} type="button" className="pos-chip" onClick={() => openStation(s)} aria-label={t('menu.editItem', { name: s.name })}>
                    {s.isActive ? s.name : t('menu.stationOff', { name: s.name })}
                  </button>
                ))}
              </div>
            )}
          </section>}

          <section className="pos-card pos-menu-cats" aria-labelledby="menu-addon-title">
            <div className="d-flex justify-content-between align-items-center gap-2">
              <h2 id="menu-addon-title" className="h5 mb-0">{t('addon.section')}</h2>
              <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => setGroupsOpen(true)}>{t('addon.manage')}</button>
            </div>
            <p className="pos-hint mb-0">{t('addon.sectionHint')}</p>
          </section>

          {items.length > 0 && (
            <div className="d-flex flex-wrap align-items-end gap-2">
              <div>
                <label htmlFor="menu-search" className="form-label">{t('menu.search')}</label>
                <input id="menu-search" type="search" className="form-control" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div>
                <label htmlFor="menu-filter" className="form-label">{t('menu.filter')}</label>
                <select id="menu-filter" className="form-select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                  <option value="all">{t('menu.filterAll')}</option>
                  <option value="soldout">{t('menu.filterSoldOut')}</option>
                  {categories.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                </select>
              </div>
              {canStar && (
                <button type="button" className="btn btn-outline-secondary px-3" disabled={numbering} onClick={numberCodes}>{t('menu.shortCode.number')}</button>
              )}
            </div>
          )}
          {items.length > 0 && shownItems.length === 0 && <StateMessage kind="empty" message={t('menu.noMatch')} />}
          {items.length === 0 ? (
            <StateMessage kind="empty" message={t('menu.empty')} />
          ) : shownItems.length > 0 && (
            <div className="pos-card table-responsive pos-menu-table-wrap">
              <table className="table align-middle pos-menu-table">
                <thead>
                  <tr>
                    <th scope="col">{t('menu.name')}</th>
                    <th scope="col">{t('menu.category')}</th>
                    <th scope="col" className="text-end">{t('menu.price')}</th>
                    <th scope="col" className="text-end">{t('menu.taxRate')}</th>
                    <th scope="col">{t('menu.available')}</th>
                    <th scope="col"><span className="visually-hidden">{t('staff.actions')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item) => (
                    <tr key={item.id}>
                      <td className="fw-semibold pos-menu-name-cell">
                        <VegMark isVeg={item.isVeg} />
                        {item.photoVersion != null && (
                          <img className="pos-menu-thumb" src={`/api/menu/items/${item.id}/photo?v=${item.photoVersion}`} alt="" />
                        )}
                        <span>{item.name}</span>
                        {item.shortCode && <span className="badge text-bg-light border ms-1">{item.shortCode}</span>}
                        {item.outsideGst && <span className="badge text-bg-warning border ms-1">{t('menu.outsideGst.tag')}</span>}
                        {item.buyOneGetOne && <span className="badge text-bg-success ms-1"><Icon name="tags" className="me-1" />{t('menu.bogo.tag')}</span>}
                      </td>
                      <td className="pos-menu-cat-cell" data-label={t('menu.category')}>{item.category}</td>
                      <td className="text-end text-nowrap" data-label={t('menu.price')}>{formatMoney(item.price)}</td>
                      <td className="text-end text-nowrap" data-label={t('menu.taxRate')}>{item.taxRate}%</td>
                      <td data-label={t('menu.available')}>
                        <div className="form-check form-switch pos-switch">
                          <input className="form-check-input" type="checkbox" role="switch" id={`avail-${item.id}`} checked={item.isAvailable}
                            onChange={() => toggleAvailable(item)} aria-label={`${item.name}: ${t('menu.available')}`} />
                          <label className="form-check-label" htmlFor={`avail-${item.id}`}>{item.isAvailable ? t('menu.available') : t('menu.soldOut')}</label>
                        </div>
                      </td>
                      <td className="pos-menu-actions-cell">
                        <div className="pos-menu-actions">
                          {canStar ? (
                            <button type="button" className={`btn btn-sm pos-fav-btn${item.isFavorite ? ' active' : ''}`}
                              aria-label={item.isFavorite ? t('menu.favourite.remove') : t('menu.favourite.add')}
                              onClick={() => toggleFavorite(item)}>
                              <Icon name="star" />
                            </button>
                          ) : item.isFavorite ? (
                            <span className="pos-fav-btn active" aria-hidden="true"><Icon name="star" /></span>
                          ) : null}
                          <button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => openItem(item)}>{t('menu.edit')}</button>
                          <RowMenu label={t('orders.more')}>
                            <button type="button" className="pos-more-item" onClick={() => setOptionsFor(item)}>{t('options.button')}</button>
                            {has('combos') && <button type="button" className="pos-more-item" onClick={() => setComboFor(item)}>{t('combo.button')}</button>}
                            {!alone && <button type="button" className="pos-more-item" onClick={() => setRecipeFor(item)}>{t('recipe.button')}</button>}
                            {has('stock') && <button type="button" className="pos-more-item" onClick={() => setStockLinkFor(item)}>{t('stockLink.button')}</button>}
                            <button type="button" className="pos-more-item text-danger" onClick={() => setDeleting(item)}>{t('menu.delete')}</button>
                          </RowMenu>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={page} pageCount={pageCount} total={total} onPage={setPage} />
        </>
      )}

      <FormDialog open={dialog === 'item'} title={current ? t('menu.editItem', { name: current.name }) : t('menu.addItem')} submitLabel={t('staff.save')}
        busy={busy} error={generalError} onCancel={() => { if (!photoSearchOpen) close(); }} onSubmit={save}>
        <div className={`pos-photo-box${photoDragOver ? ' is-drop' : ''}`} aria-describedby={alone ? undefined : 'item-photo-paste-hint'}
          onDragEnter={onPhotoDragOver} onDragOver={onPhotoDragOver} onDragLeave={onPhotoDragLeave} onDrop={onPhotoDrop}>
          {photoDragOver && <span className="pos-photo-drop-label">{t('menu.photo.dropHere')}</span>}
          <div className="pos-photo-preview">
            {current?.photoVersion != null ? (
              <img src={`/api/menu/items/${current.id}/photo?v=${current.photoVersion}`} alt="" />
            ) : pendingPhotoFile ? (
              <PendingPhotoPreview file={pendingPhotoFile} label={t('menu.photo.ready')} />
            ) : (
              <span className="pos-hint mb-0">{t('menu.photo.none')}</span>
            )}
          </div>
          <div className="pos-photo-controls">
            <label htmlFor="item-photo-file" className={`btn btn-outline-primary btn-sm mb-0${photoBusy ? ' disabled' : ''}`}>
              {t('menu.photo.upload')}
            </label>
            <input id="item-photo-file" type="file" accept="image/*" className="visually-hidden" disabled={photoBusy} onChange={handlePhotoSelect} />
            {current && photoSearchAvailable !== false && (
              <button type="button" className="btn btn-outline-secondary btn-sm" disabled={photoBusy} onClick={() => setPhotoSearchOpen(true)}>
                {t('menu.photo.find')}
              </button>
            )}
            {(current?.photoVersion != null || pendingPhotoFile != null) && (
              <button type="button" className="btn btn-outline-danger btn-sm" disabled={photoBusy} onClick={handleRemovePhoto}>
                {t('menu.photo.remove')}
              </button>
            )}
            {photoBusy && <span className="pos-hint mb-0">{t('menu.photo.saving')}</span>}
            {!alone && <span id="item-photo-paste-hint" className="pos-hint mb-0 d-block w-100">{t('menu.photo.pasteHint')}</span>}
            {current?.photoCredit && current?.photoCreditUrl && (
              <a href={current.photoCreditUrl} target="_blank" rel="noopener noreferrer" className="small text-muted d-block w-100">
                {t('menu.photo.creditBy', { name: current.photoCredit })}
              </a>
            )}
          </div>
        </div>
        <Field id="item-name" label={t('menu.name')} error={errors.name}>
          <input id="item-name" className={`form-control${errors.name ? ' is-invalid' : ''}`} maxLength={100} value={form.name ?? ''} onChange={set('name')} />
        </Field>
        <Field id="item-category" label={t('menu.category')} error={errors.categoryid}>
          <select id="item-category" className={`form-select${errors.categoryid ? ' is-invalid' : ''}`} value={form.categoryId ?? ''} onChange={set('categoryId')}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {stations.length > 0 && (
          <Field id="item-station" label={t('menu.station')} error={errors.stationid}>
            <select id="item-station" className={`form-select${errors.stationid ? ' is-invalid' : ''}`} value={form.stationId ?? ''} onChange={set('stationId')}>
              <option value="">{t('menu.mainKitchen')}</option>
              {stations.filter((s) => s.isActive || String(s.id) === form.stationId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        )}
        <div className="d-flex gap-3">
          <div className="flex-grow-1">
            <Field id="item-price" label={t('menu.price')} error={errors.price}>
              <input id="item-price" type="number" inputMode="decimal" min="0" step="0.5" className={`form-control${errors.price ? ' is-invalid' : ''}`}
                value={form.price ?? ''} onChange={set('price')} />
            </Field>
            <Field id="item-sellunit" label={t('menu.sellBy')}>
              <select id="item-sellunit" className="form-select" value={form.sellUnit ?? 'piece'} onChange={set('sellUnit')}>
                <option value="piece">{t('menu.sellBy.piece')}</option>
                <option value="kg">{t('menu.sellBy.kg')}</option>
                <option value="litre">{t('menu.sellBy.litre')}</option>
              </select>
            </Field>
          </div>
          <div className="flex-grow-1">
            <Field id="item-tax" label={t('menu.taxRate')} error={errors.taxrate}>
              <select id="item-tax" className="form-select" value={form.taxRate ?? '5'} onChange={set('taxRate')}>
                {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
              </select>
            </Field>
          </div>
        </div>
        <Field id="item-description" label={t('menu.description')} error={errors.description}>
          <textarea id="item-description" className="form-control" rows={2} maxLength={500} value={form.description ?? ''} onChange={set('description')} />
        </Field>
        <div className="d-flex gap-4 flex-wrap">
          <div className="pos-check">
            <input id="item-veg" type="checkbox" className="form-check-input" checked={!!form.isVeg} onChange={set('isVeg')} />
            <label htmlFor="item-veg" className="mb-0 fw-semibold">{t('menu.veg')}</label>
          </div>
          <div className="pos-check">
            <input id="item-available" type="checkbox" className="form-check-input" checked={!!form.isAvailable} onChange={set('isAvailable')} />
            <label htmlFor="item-available" className="mb-0 fw-semibold">{t('menu.available')}</label>
          </div>
          <div className="pos-check">
            <input id="item-outside-gst" type="checkbox" className="form-check-input" checked={!!form.outsideGst} onChange={set('outsideGst')}
              aria-describedby={form.outsideGst ? 'item-outside-gst-hint' : undefined} />
            <label htmlFor="item-outside-gst" className="mb-0 fw-semibold">{t('menu.outsideGst')}</label>
          </div>
          {!alone && <div className="pos-check">
            <input id="item-bogo" type="checkbox" className="form-check-input" checked={!!form.buyOneGetOne} onChange={set('buyOneGetOne')}
              aria-describedby={form.buyOneGetOne ? 'item-bogo-hint' : undefined} />
            <label htmlFor="item-bogo" className="mb-0 fw-semibold">{t('menu.bogo')}</label>
          </div>}
        </div>
        {form.outsideGst && <p id="item-outside-gst-hint" className="pos-hint mb-0">{t('menu.outsideGst.hint')}</p>}
        {form.buyOneGetOne && <p id="item-bogo-hint" className="pos-hint mb-0">{t('menu.bogo.hint')}</p>}
        <Field id="item-shortcode" label={t('menu.shortCode')} error={errors.shortcode}>
          <input id="item-shortcode" className={`form-control${errors.shortcode ? ' is-invalid' : ''}`} maxLength={10} autoComplete="off" autoCapitalize="characters"
            aria-describedby="item-shortcode-hint" value={form.shortCode ?? ''} onChange={set('shortCode')} />
          <div id="item-shortcode-hint" className="pos-hint mb-0">{t('menu.shortCode.hint')}</div>
        </Field>
        <Field id="item-sort" label={t('menu.sortOrder')}>
          <input id="item-sort" type="number" className="form-control" value={form.sortOrder ?? '0'} onChange={set('sortOrder')} />
        </Field>
      </FormDialog>

      <MenuOptionsDialog item={optionsFor} onClose={() => setOptionsFor(null)} />
      <ComboDialog item={comboFor} items={items} onClose={() => setComboFor(null)} />
      <AddOnGroupsDialog open={groupsOpen} onClose={() => setGroupsOpen(false)} />
      <RecipeDialog item={recipeFor} onClose={() => setRecipeFor(null)} />
      <StockLinkDialog item={stockLinkFor} onClose={() => setStockLinkFor(null)} />
      <PhotoSearchDialog
        open={photoSearchOpen}
        initialQuery={form.name || current?.name || ''}
        itemId={current?.id}
        onClose={() => setPhotoSearchOpen(false)}
        onUnavailable={() => setPhotoSearchAvailable(false)}
        onPicked={(data) => {
          const patch = {
            photoVersion: data?.photoVersion ?? Date.now(),
            photoCredit: data?.credit ?? null,
            photoCreditUrl: data?.creditUrl ?? null,
          };
          setCurrent((c) => (c && c.id === current?.id ? { ...c, ...patch } : c));
          setItems((list) => list.map((it) => (it.id === current?.id ? { ...it, ...patch } : it)));
          setPhotoSearchOpen(false);
        }}
      />
      <FormDialog open={dialog === 'category'} title={current ? t('menu.editItem', { name: current.name }) : t('menu.addCategory')} submitLabel={t('staff.save')}
        busy={busy} error={generalError} onCancel={close} onSubmit={save}>
        <Field id="category-name" label={t('menu.categoryName')} error={errors.name}>
          <input id="category-name" className={`form-control${errors.name ? ' is-invalid' : ''}`} maxLength={100} value={form.name ?? ''} onChange={set('name')} />
        </Field>
        <Field id="category-sort" label={t('menu.sortOrder')}>
          <input id="category-sort" type="number" className="form-control" value={form.sortOrder ?? '0'} onChange={set('sortOrder')} />
        </Field>
        <div className="d-flex gap-3">
          <div className="flex-grow-1">
            <Field id="category-from" label={t('menu.servedFrom')} error={errors.availablefrom}>
              <input id="category-from" type="time" className={`form-control${errors.availablefrom ? ' is-invalid' : ''}`}
                value={form.availableFrom ?? ''} onChange={set('availableFrom')} />
            </Field>
          </div>
          <div className="flex-grow-1">
            <Field id="category-to" label={t('menu.servedTo')}>
              <input id="category-to" type="time" className="form-control" value={form.availableTo ?? ''} onChange={set('availableTo')} />
            </Field>
          </div>
        </div>
        <p className="pos-hint mb-0">{t('menu.hoursHint')}</p>
      </FormDialog>

      <FormDialog open={dialog === 'station'} title={current ? t('menu.editItem', { name: current.name }) : t('menu.addStation')} submitLabel={t('staff.save')}
        busy={busy} error={generalError} onCancel={close} onSubmit={save}>
        <Field id="station-name" label={t('menu.stationName')} error={errors.name}>
          <input id="station-name" className={`form-control${errors.name ? ' is-invalid' : ''}`} maxLength={40} value={form.name ?? ''} onChange={set('name')} />
        </Field>
        <Field id="station-sort" label={t('menu.sortOrder')}>
          <input id="station-sort" type="number" className="form-control" value={form.sortOrder ?? '0'} onChange={set('sortOrder')} />
        </Field>
        <div className="pos-check">
          <input id="station-active" type="checkbox" className="form-check-input" checked={!!form.isActive} onChange={set('isActive')} />
          <label htmlFor="station-active" className="mb-0 fw-semibold">{t('menu.stationActive')}</label>
        </div>
      </FormDialog>

      <ConfirmDialog open={!!deleting} title={t('menu.deleteTitle', { name: deleting?.name ?? '' })} message={t('menu.deleteHint')}
        confirmLabel={t('menu.delete')} danger onCancel={() => setDeleting(null)} onConfirm={confirmDelete} />
    </main>
  );
}
