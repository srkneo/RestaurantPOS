import React, { useCallback, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { usePhoneFiles, when } from './files';
import { usePhoneWords } from './words';

// OFFA4: on a new phone, "I already have my shop": choose the file, look whether it is the right shop, go on with it. The PIN is the old one.
export default function HaveShop({ onBack, reload = () => window.location.replace('/') }) {
  const w = usePhoneWords();
  const { lang } = useI18n();
  const [about, setAbout] = useState(null);
  const [problem, setProblem] = useState(null);
  const heard = useCallback((event) => {
    if (event.type === 'picked') { setAbout(event.about); setProblem(null); }
    if (event.type === 'error') { setAbout(null); setProblem(event.code); }
  }, []);
  const { start } = usePhoneFiles(heard);
  const take = () => {
    const wrong = window.AioFiles.takeOver();
    // The engine starts again with the shop from the file and finishes the import (backup.js, finishImport).
    if (wrong) setProblem(wrong); else reload();
  };
  return (
    <div className="pos-login-card">
      <h1>{w(about ? 'isThisIt' : 'have')}</h1>
      {about ? (
        <>
          <div><strong className="fs-4">{about.shop}</strong><p className="mb-0">{w('inside', { items: about.items, bills: about.bills })}</p>
            {about.lastBill && <p className="mb-0">{w('lastBill', { number: about.lastBill, when: when(lang, about.lastBillAt) })}</p>}</div>
          {about.kind !== 'move' && <p className="mb-0">{w('fromBackup', { when: when(lang, about.madeAt) })}</p>}
          <button type="button" className="btn btn-primary btn-lg" onClick={take}>{w('takeIt')}</button>
        </>
      ) : <p className="text-body-secondary mb-0">{w('pickHint')}</p>}
      {problem && <p className="text-danger mb-0" role="alert">{w(`file-${problem}`)}</p>}
      <button type="button" className={`btn btn-lg ${about ? 'btn-outline-secondary' : 'btn-primary'}`} onClick={() => start('pickFile')}>{w('pick')}</button>
      <button type="button" className="btn btn-link p-0" onClick={onBack}>{w('back')}</button>
    </div>
  );
}
