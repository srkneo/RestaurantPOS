import React, { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import { usePhoneFiles, when } from './files';
import { fingerReady } from './finger';
import { usePhoneWords } from './words';

// OFFA4: Admin, Backup and new phone. Three things, in the order of how often they are needed: the backup by itself, a copy, the move.
function Card({ title, hint, children }) {
  return <section className="card mb-3"><div className="card-body d-flex flex-column gap-3"><h2 className="h5 mb-0">{title}</h2>{hint && <p className="text-body-secondary mb-0">{hint}</p>}{children}</div></section>;
}
const Big = ({ primary = false, ...props }) => <button type="button" className={`btn btn-lg ${primary ? 'btn-primary' : 'btn-outline-secondary'}`} {...props} />;

// FINGER1: stands here because this page is only for the owner. Without a saved finger there is nothing to switch.
function FingerCard() {
  const w = usePhoneWords();
  const [on, setOn] = useState(null);
  useEffect(() => { if (fingerReady()) fetch('/api/phone').then((res) => res.json()).then((now) => setOn(now.finger !== false)).catch(() => {}); }, []);
  if (on === null) return null;
  const change = async (next) => {
    const res = await fetch('/api/phone/finger', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: next }) });
    if (res.ok) setOn(next);
  };
  return (
    <Card title={w('finger')} hint={w('fingerHint')}>
      <div className="form-check form-switch mb-0"><input id="phone-finger" type="checkbox" role="switch" className="form-check-input" checked={on} onChange={(e) => change(e.target.checked)} /><label className="form-check-label" htmlFor="phone-finger">{w('fingerSwitch')}</label></div>
    </Card>
  );
}

export default function PhoneDataPage() {
  const w = usePhoneWords();
  const { lang } = useI18n();
  const [moved, setMoved] = useState(null);
  const [asking, setAsking] = useState(null);
  const change = useCallback((method) => fetch('/api/phone/moved', { method }).then(() => setMoved(method === 'POST')), []);
  // The old phone stops only when the file is really made; a window that was closed changes nothing.
  const heard = useCallback((event) => { if (event.kind === 'move' && ['saved', 'sent'].includes(event.type)) change('POST'); }, [change]);
  const { info, event, busy, start } = usePhoneFiles(heard);
  useEffect(() => { fetch('/api/phone/backup').then((res) => res.json()).then((now) => setMoved(now.moved)).catch(() => {}); }, []);

  const told = event?.type === 'error' ? w(`file-${event.code}`) : null;
  const ask = (kind, how) => setAsking({ title: w('moveTitle'), message: w('moveAsk'), confirm: w('moveGo'), go: () => start(how, kind) });

  return (
    <main className="container py-3" style={{ maxWidth: 720 }}>
      <h1 className="h3 mb-3">{w('data')}</h1>
      <div aria-live="polite">
        {busy && <p className="text-body-secondary">{w('busy')}</p>}
        {told && <p className="alert alert-danger" role="alert">{told}</p>}
        {event && !told && <p className="alert alert-success">{w('done')}</p>}
      </div>
      {moved && (
        <Card title={w('moved')}>
          <Big onClick={() => setAsking({ title: w('stay'), message: w('stayAsk'), confirm: w('stay'), go: () => change('DELETE') })}>{w('stay')}</Big>
        </Card>
      )}
      {moved === false && (
        <Card title={w('backupTitle')} hint={w('backupHint')}>
          {info.place && <p className="mb-0">{w(info.place === 'Google Drive' ? 'placeDrive' : 'placePhone')}</p>}
          <p className="mb-0"><strong>{info.lastAt ? w('lastBackup', { when: when(lang, info.lastAt) }) : w('noBackup')}</strong></p>
          {info.lastError && <p className="text-danger mb-0">{w(`file-${info.lastError}`)}</p>}
          {info.place ? <Big primary disabled={busy} onClick={() => start('backupNow')}>{w('backupNow')}</Big> : null}
          <Big primary={!info.place} disabled={busy} onClick={() => start('choosePlace')}>{w(info.place ? 'otherPlace' : 'choosePlace')}</Big>
          {!info.place && <p className="small text-body-secondary mb-0">{w('choosePlaceHint')}</p>}
        </Card>
      )}
      {moved === false && (
        <Card title={w('copyTitle')} hint={w('copyHint')}>
          <Big disabled={busy} onClick={() => start('saveFile', 'backup')}>{w('moveSave')}</Big>
          <Big disabled={busy} onClick={() => start('sendFile', 'backup')}>{w('moveSend')}</Big>
        </Card>
      )}
      <Card title={w('moveTitle')} hint={w('moveHint')}>
        <Big disabled={busy} onClick={() => (moved ? start('sendFile', 'move') : ask('move', 'sendFile'))}>{w('moveSend')}</Big>
        <Big disabled={busy} onClick={() => (moved ? start('saveFile', 'move') : ask('move', 'saveFile'))}>{w('moveSave')}</Big>
      </Card>
      <FingerCard />
      <ConfirmDialog open={asking !== null} title={asking?.title} message={asking?.message} confirmLabel={asking?.confirm} onCancel={() => setAsking(null)} onConfirm={() => { asking.go(); setAsking(null); }} />
    </main>
  );
}
