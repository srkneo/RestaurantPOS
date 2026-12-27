import React, { useEffect, useState } from 'react';
import { loadAbout, telLink, whatsAppLink } from '../about/about';
import { useT } from '../i18n/I18nContext';

// SELF1 (owner, 25 Dec 2026): help with the set-up from far. Windows brings its own screen sharing (Quick Assist), so nothing is
// installed: the shop calls us, gets a code and allows it. The warning is as important as the steps.
export default function RemoteHelpCard() {
  const t = useT();
  const [about, setAbout] = useState(null);
  useEffect(() => {
    let alive = true;
    Promise.resolve(loadAbout()).then((data) => { if (alive) setAbout(data); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const number = about?.whatsApp || about?.phone;
  const chat = number ? whatsAppLink(number) : null;
  return (
    <details className="pos-card">
      <summary className="fw-semibold">{t('remote.title')}</summary>
      <ol className="mt-2 mb-2">
        {['ask', 'open', 'code', 'allow'].map((s) => <li key={s}>{t(`remote.${s}`)}</li>)}
      </ol>
      <p className="mb-2 text-danger">{t('remote.careful')}</p>
      <div className="d-flex flex-wrap gap-2">
        {chat && <a className="btn btn-success px-4" href={`${chat}?text=${encodeURIComponent(t('remote.message'))}`} target="_blank" rel="noopener noreferrer">{t('about.whatsApp')}</a>}
        {about?.phone && <a className="btn btn-outline-secondary px-4" href={telLink(about.phone)}>{t('about.call')}</a>}
      </div>
    </details>
  );
}
