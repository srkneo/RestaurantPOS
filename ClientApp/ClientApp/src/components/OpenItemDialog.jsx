import React, { useEffect, useState } from 'react';
import DialogHeader from '../ui/DialogHeader';
import { useT } from '../i18n/I18nContext';
import { OPEN_NAME_MAX, OPEN_QTY_MAX, checkOpenItem } from './openItemsPos';

// OPEN1b: add an open item (name, price, quantity), or with pinOnly just ask a cashier for the manager PIN.
export default function OpenItemDialog({ open, pinOnly = false, needsPin = false, maxPrice, onAdd, onPin, onClose }) {
  const t = useT();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName('');
    setPrice('');
    setQuantity('1');
    setPin('');
    setError('');
  }, [open]);

  if (!open) return null;
  const askPin = pinOnly || needsPin;

  const submit = (e) => {
    e.preventDefault();
    if (!pinOnly) {
      const problem = checkOpenItem({ name, price, quantity }, maxPrice);
      if (problem) { setError(t(problem.key, problem.values)); return; }
    }
    if (askPin && !pin.trim()) { setError(t('approval.pinRequired')); return; }
    if (pinOnly) onPin(pin.trim());
    else onAdd({ name: name.trim(), price: Number(price), quantity: Number(quantity) }, askPin ? pin.trim() : '');
  };

  return (
    <div className="pos-overlay" role="presentation" onClick={onClose}>
      <form className="pos-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="pos-open-title"
        onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <DialogHeader id="pos-open-title" title={pinOnly ? t('openItem.pinTitle') : t('openItem.title')} onClose={onClose} />
        {!pinOnly && (
          <>
            <div>
              <label htmlFor="open-name" className="form-label">{t('openItem.name')}</label>
              <input id="open-name" className="form-control" maxLength={OPEN_NAME_MAX} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="d-flex gap-2">
              <div className="flex-grow-1">
                <label htmlFor="open-price" className="form-label">{t('openItem.price')}</label>
                <input id="open-price" type="number" min="0.5" step="0.5" max={maxPrice} className="form-control" value={price} onChange={(e) => setPrice(e.target.value)} />
              </div>
              <div style={{ width: '7rem' }}>
                <label htmlFor="open-qty" className="form-label">{t('openItem.quantity')}</label>
                <input id="open-qty" type="number" min="1" max={OPEN_QTY_MAX} step="1" className="form-control" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
            </div>
          </>
        )}
        {askPin && (
          <div>
            <label htmlFor="open-pin" className="form-label">{t('approval.pin')}</label>
            <input id="open-pin" type="text" inputMode="numeric" autoComplete="off" maxLength={6} className="form-control" autoFocus={pinOnly}
              style={{ WebkitTextSecurity: 'disc' }} data-lpignore="true" data-1p-ignore="true" value={pin} onChange={(e) => setPin(e.target.value)} />
          </div>
        )}
        {error && <div className="alert alert-danger py-2 mb-0" role="alert">{error}</div>}
        <div className="d-flex justify-content-end gap-2">
          <button type="button" className="btn btn-outline-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary">{pinOnly ? t('common.ok') : t('openItem.add')}</button>
        </div>
      </form>
    </div>
  );
}
