import React, { useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import FormDialog from '../ui/FormDialog';
import useLicenceRequired from '../licence/useLicenceRequired';

// CONNECT1 (owner, 26 Dec 2026): on a shop PC, a phone or tablet scans a code instead of typing the address of the PC.
// kitchen: the shop has a kitchen screen. onTypeCode opens the window where the 6 digits of the kitchen screen are typed.
export default function ConnectDevice({ kitchen, onTypeCode }) {
  const t = useT();
  const { showToast } = useToast();
  const shopPc = useLicenceRequired();
  const [found, setFound] = useState(null);
  const [kind, setKind] = useState('kitchen');
  if (!shopPc) return null;

  const open = async () => {
    try {
      const res = await fetch('/api/licence/address');
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      if (body.available) {
        setKind(kitchen ? 'kitchen' : 'till');
        setFound(body);
      } else showToast(t('connect.notHere'));
    } catch {
      showToast(t('common.error'), 'error');
    }
  };
  const close = () => setFound(null);
  const link = found?.[kind];
  const forKitchen = kind === 'kitchen';
  const next = () => {
    close();
    if (forKitchen && link) onTypeCode();
  };

  return (
    <>
      <button type="button" className="btn btn-outline-primary px-3" onClick={open}>{t('connect.button')}</button>
      <FormDialog open={found !== null} title={t('connect.title')} submitLabel={t(forKitchen && link ? 'connect.typeCode' : 'common.close')} hideCancel onCancel={close} onSubmit={next}>
        {!link && <p className="mb-0" role="alert">{t('connect.none')}</p>}
        {link && (
          <>
            {kitchen && (
              <div className="btn-group" role="group" aria-label={t('connect.title')}>
                {['kitchen', 'till'].map((k) => (
                  <button key={k} type="button" className={`btn ${kind === k ? 'btn-primary' : 'btn-outline-primary'}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{t(`connect.${k}`)}</button>
                ))}
              </div>
            )}
            <ol className="mb-0 ps-3">
              <li>{t('connect.wifi')}</li>
              <li>{t('connect.scan')}</li>
              <li>{t(forKitchen ? 'connect.kitchenNext' : 'connect.tillNext')}</li>
            </ol>
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(link.qr)}`} alt={link.url} width="176" height="176" className="align-self-center bg-white rounded" />
            <p className="mb-0 text-center">{t('connect.typed')}<br /><strong className="fs-5 user-select-all">{link.url.replace(/\/login$/, '')}</strong></p>
            {found.others.length > 0 && <p className="pos-hint mb-0 text-center">{t('connect.others', { list: found.others.join(', ') })}</p>}
          </>
        )}
      </FormDialog>
    </>
  );
}
