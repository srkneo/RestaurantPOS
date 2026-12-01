import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import { readErrors, send } from '../ui/forms';
import StockCreateDialog from './StockCreateDialog';

// ST5c: the stock unit that fits how a menu item is sold (same rule as StockLinkEndpoints.StockUnitFor on the server).
export const stockUnitFor = (sellUnit) => (sellUnit === 'kg' ? 'kg' : sellUnit === 'litre' ? 'l' : 'pcs');

// Owner and manager: the one stock item a menu item is sold straight from (a dairy sells paneer as it is).
// Each sale takes exactly the amount sold. The server refuses a link next to a recipe, a wrong unit or another outlet's stock.
export default function StockLinkDialog({ item, onClose }) {
  const t = useT();
  const { showToast } = useToast();
  const [stock, setStock] = useState(null);
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!item) return undefined;
    let alive = true;
    setStock(null);
    setChosen('');
    setBlocked(false);
    setError(null);
    Promise.all([fetch('/api/stock'), fetch(`/api/menu/${item.id}/stock-link`)])
      .then(async ([s, l]) => {
        if (s.status === 403 || l.status === 403) {
          // C6: the business does not have stock; the server says why.
          const body = await (l.status === 403 ? l : s).json().catch(() => null);
          if (!alive) return;
          setBlocked(true);
          setStock([]);
          setError((body && body.message) || '');
          return;
        }
        if (!s.ok || !l.ok) throw new Error('load');
        const [list, link] = [await s.json(), await l.json()];
        if (!alive) return;
        setStock(list);
        setChosen(link && link.stockItemId != null ? String(link.stockItemId) : '');
      })
      .catch(() => {
        // Not loaded: Save link stays disabled, so an existing link is never removed by mistake.
        if (alive) { setBlocked(true); setStock([]); setError(''); }
      });
    return () => { alive = false; };
  }, [item]);

  if (!item) return null;

  const unit = stockUnitFor(item.sellUnit);
  const fitting = (stock ?? []).filter((s) => String(s.unit).toLowerCase() === unit || String(s.id) === chosen);
  const nameTaken = (stock ?? []).some((s) => s.name.trim().toLowerCase() === item.name.trim().toLowerCase());

  // FIX8: Create stock item opens a small window for the quantity in stock now; it creates and links in one go.
  const create = () => {
    setError(null);
    setCreating(true);
  };

  // Created but the link was refused: back to the choices with the new stock item chosen and the server's message.
  const createdNotLinked = (created, message) => {
    setStock([...(stock ?? []), created]);
    setChosen(String(created.id));
    setCreating(false);
    setError(message);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await send(`/api/menu/${item.id}/stock-link`, 'PUT', { stockItemId: chosen === '' ? null : Number(chosen) });
      if (!res.ok) {
        const errs = await readErrors(res);
        setError(errs.stockitemid || errs.general || '');
        return;
      }
      const link = await res.json();
      showToast(link.stockItemId == null
        ? t('stockLink.removed', { name: item.name })
        : t('stockLink.saved', { name: item.name, stock: link.name }));
      onClose();
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setBusy(false);
    }
  };

  if (creating) {
    return <StockCreateDialog item={item} unit={unit} onCancel={() => setCreating(false)} onLinked={() => onClose()} onCreatedNotLinked={createdNotLinked} />;
  }

  return (
    <FormDialog open title={t('stockLink.title', { name: item.name })} submitLabel={t('stockLink.save')} busy={busy || stock === null || blocked}
      error={error === null ? undefined : (error || t('common.error'))} onCancel={onClose} onSubmit={save}>
      <p className="small text-body-secondary mb-0">{t(`stockLink.hint.${unit}`)}</p>
      {stock !== null && !blocked && (
        <fieldset className="d-flex flex-column gap-1">
          <legend className="form-label fs-6">{t('stockLink.label')}</legend>
          <div className="form-check">
            <input className="form-check-input" type="radio" id="stock-link-none" name="stock-link" checked={chosen === ''} onChange={() => setChosen('')} />
            <label className="form-check-label" htmlFor="stock-link-none">{t('stockLink.none')}</label>
          </div>
          {fitting.map((s) => (
            <div key={s.id} className="form-check">
              <input className="form-check-input" type="radio" id={`stock-link-${s.id}`} name="stock-link" checked={chosen === String(s.id)}
                onChange={() => setChosen(String(s.id))} />
              <label className="form-check-label" htmlFor={`stock-link-${s.id}`}>{s.name}</label>
            </div>
          ))}
        </fieldset>
      )}
      {stock !== null && !blocked && fitting.length === 0 && <p className="mb-0">{t('stockLink.noneFitting', { unit })}</p>}
      {stock !== null && !blocked && !nameTaken && (
        <div>
          <button type="button" className="btn btn-outline-secondary btn-sm" disabled={busy} onClick={create}>{t('stockLink.create')}</button>
        </div>
      )}
    </FormDialog>
  );
}
