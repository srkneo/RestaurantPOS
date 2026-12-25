import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { loadAbout, telLink } from './about';

// WORDS1 (owner, 24 Dec 2026): messages say "Ask your provider", but shops don't know who that is. This line gives the name and the phone.
export default function SupportLine() {
  const t = useT();
  const [about, setAbout] = useState(null);
  useEffect(() => {
    let live = true;
    loadAbout().then((data) => { if (live) setAbout(data); });
    return () => { live = false; };
  }, []);
  if (!about?.phone) return null;
  return <p className="text-center">{t('about.provider', { name: about.companyName || t('app.name') })} <a href={telLink(about.phone)}>{about.phone}</a></p>;
}
