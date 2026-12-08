import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { refreshShopPc, sendShopPc } from './routes/shopPc';

// PRN4: the owner sets the printer on the shop PC (shop PC edition only). The cloud answers 404 and other roles 403,
// so the block stays hidden there.
const TEST_BYTES = () => new TextEncoder().encode('\x1b@AllInOne POS\nShop PC printer test\n\n\n\x1dV\x00');

const text = (t, key, fallback) => {
  const v = t(key);
  return v === key ? fallback : v;
};

export default function ShopPrinterSettings() {
  const t = useT();
  const { showToast } = useToast();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    // After the page's own requests (setTimeout), so the page keeps its order of calls.
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/shop-printer');
        if (!res?.ok) return;
        const data = await res.json();
        if (live && typeof data?.printerTarget === 'string') {
          setForm({
            printerTarget: data?.printerTarget || 'none',
            printerAddress: data?.printerAddress || '',
            printerDevice: data?.printerDevice || '/dev/usb/lp0',
          });
        }
      } catch {
        // not a shop PC, or offline: no block
      }
    }, 0);
    return () => { live = false; clearTimeout(timer); };
  }, []);

  if (!form) return null;

  const change = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/shop-printer', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const first = Object.values(data?.errors ?? {})[0]?.[0];
        setError(first || data?.message || text(t, 'printer.failed', 'Could not print. Check the printer is on and paired.'));
        return false;
      }
      showToast(text(t, 'printer.shopSaved', 'Shop PC printer saved.'));
      refreshShopPc();
      return true;
    } catch {
      setError(text(t, 'common.error', 'Something went wrong.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    if (!(await save())) return;
    try {
      await sendShopPc(TEST_BYTES(), { kind: 'test' });
      showToast(text(t, 'printer.shopTestDone', 'Test sent to the shop PC printer.'));
    } catch (err) {
      setError(err?.message || text(t, 'printer.shopNoAnswer', 'Printer did not answer.'));
    }
  };

  return (
    <div className="d-flex flex-column gap-2 border-top pt-3" data-testid="shop-printer-settings">
      <h3 className="h6 mb-0">{text(t, 'printer.shopTarget', 'Printer on the shop PC')}</h3>
      <p className="pos-hint mb-0">{text(t, 'printer.shopHelp', 'Phones and tablets in this shop print through the shop PC.')}</p>
      <div>
        <label htmlFor="shop-printer-target" className="form-label">{text(t, 'printer.shopTarget', 'Printer on the shop PC')}</label>
        <select id="shop-printer-target" className="form-select" value={form.printerTarget} onChange={change('printerTarget')}>
          <option value="none">{text(t, 'printer.shopNone', 'None')}</option>
          <option value="network">{text(t, 'printer.shopNetwork', 'Network printer (IP address)')}</option>
          <option value="usb">{text(t, 'printer.shopUsb', 'USB printer')}</option>
        </select>
      </div>
      {form.printerTarget === 'network' && (
        <div>
          <label htmlFor="shop-printer-address" className="form-label">{text(t, 'printer.shopAddress', 'Printer address')}</label>
          <input id="shop-printer-address" className="form-control" inputMode="decimal" placeholder="192.168.1.50:9100"
            value={form.printerAddress} onChange={change('printerAddress')} />
        </div>
      )}
      {form.printerTarget === 'usb' && (
        <div>
          <label htmlFor="shop-printer-device" className="form-label">{text(t, 'printer.shopDevice', 'USB device')}</label>
          <input id="shop-printer-device" className="form-control" placeholder="/dev/usb/lp0"
            value={form.printerDevice} onChange={change('printerDevice')} />
        </div>
      )}
      {error && <p className="text-danger mb-0" role="alert">{error}</p>}
      <div className="d-flex gap-2 flex-wrap">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{text(t, 'printer.shopSave', 'Save')}</button>
        {form.printerTarget !== 'none' && (
          <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={test}>
            {text(t, 'printer.shopTest', 'Test print on the shop PC')}
          </button>
        )}
      </div>
    </div>
  );
}
