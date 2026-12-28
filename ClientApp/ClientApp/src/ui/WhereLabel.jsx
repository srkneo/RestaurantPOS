import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';

// WHERE1 (owner, 28 Dec 2026): the online version and the Shop PC version look the same, also as Windows programs. This line says
// which one is open. It shows nothing while the server has not answered, because a wrong word is worse than none.
// The header has room for two words; the sign-in page says it in full.
export default function WhereLabel({ full = false }) {
  const t = useT();
  const [shopPc, setShopPc] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/licence/status');
        const body = res.ok ? await res.json() : null;
        if (alive && typeof body?.required === 'boolean') setShopPc(body.required);
      } catch { /* no answer, no word */ }
    })();
    return () => { alive = false; };
  }, []);

  if (shopPc === null) return null;
  const word = shopPc ? 'where.shop' : 'where.online';
  return <small className="pos-where" data-testid="pos-where" title={t(shopPc ? 'where.shopHint' : 'where.onlineHint')}>{t(full ? `${word}Full` : word)}</small>;
}
