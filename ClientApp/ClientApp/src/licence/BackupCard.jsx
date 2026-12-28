import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { readErrors, send } from '../ui/forms';
import { parseServerDate } from '../ui/format';

const LOOK_EVERY = 2000;
const EVERY = [1, 2, 7, 30];
const CLOUD = ['none', 'onedrive', 'google'];
const CLOUD_LOOK_EVERY = 10 * 1000;
// A shop PC with Docker takes the request within 2 minutes and does not say that it has begun; after this the page stops waiting.
const WAIT_AT_MOST = 5 * 60 * 1000;

// Backups (shop PC only): the newest backup, the newest copy to the USB disk or NAS, and "Back up now".
// BKBAR1 (owner, 26 Dec 2026: "there is no backup progress bar"): a moving bar until the backup is done, then what came out of it.
export default function BackupCard() {
  const t = useT();
  const { showToast } = useToast();
  const [backups, setBackups] = useState(null);
  // The request that is waited for: { before: the time of the last check, at: when it was pressed }.
  const [asked, setAsked] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/licence/backups');
      if (res.ok) setBackups(await res.json());
    } catch {
      // Not shown when it cannot be read; while waiting it is read again.
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const running = backups?.available === true && (backups.requested || (asked !== null && backups.checkedAt === asked.before));
  useEffect(() => {
    if (!running) return undefined;
    // Opened while a backup runs that somebody else asked for.
    if (asked === null) setAsked({ before: backups.checkedAt, at: Date.now() });
    const timer = setInterval(() => {
      if (asked !== null && Date.now() - asked.at > WAIT_AT_MOST) setAsked(null);
      load();
    }, LOOK_EVERY);
    return () => clearInterval(timer);
  }, [running, asked, backups?.checkedAt, load]);

  useEffect(() => {
    if (running || asked === null) return;
    setAsked(null);
    if (backups.result === 'failed') showToast(backups.message || t('common.error'), 'error');
    else if (backups.result === 'copied') showToast(t('backup.doneCopied'));
    else showToast(t(backups.cloudState ? 'backup.doneCloud' : 'backup.doneHere', { place: t(`backup.cloud.${backups.cloud}`) }));
    // The yellow bar on top looks again.
    window.dispatchEvent(new Event('backups-changed'));
  }, [running, asked, backups, showToast, t]);

  const backUpNow = async () => {
    try {
      const res = await send('/api/licence/backups/run', 'POST');
      if (res.ok) {
        setAsked({ before: backups.checkedAt, at: Date.now() });
        setBackups(await res.json());
      } else {
        const errors = await readErrors(res);
        showToast(errors.general || t('common.error'), 'error');
      }
    } catch {
      showToast(t('common.error'), 'error');
    }
  };

  // CLOUDBK1: the POS window on the shop PC copies within half a minute; until then the page looks again.
  const waiting = !running && backups?.cloudState === 'waiting';
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(load, CLOUD_LOOK_EVERY);
    return () => clearInterval(timer);
  }, [waiting, load]);

  // BKEVERY1: how often the PC makes a backup by itself; CLOUDBK1: where it is copied. A list shows the new choice only when it is saved.
  const [saving, setSaving] = useState(false);
  const change = async (what, body) => {
    setSaving(true);
    try {
      const res = await send(`/api/licence/backups/${what}`, 'PUT', body);
      if (res.ok) {
        setBackups(await res.json());
        showToast(t('backup.everySaved'));
        window.dispatchEvent(new Event('backups-changed'));
      } else showToast((await readErrors(res)).general || t('common.error'), 'error');
    } catch {
      showToast(t('common.error'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const timeText = (value) => parseServerDate(value)?.toLocaleString() ?? t('backup.never');
  if (backups?.available !== true) return null;
  return (
    <div className="pos-card d-flex flex-column gap-2 p-3 p-md-4">
      <h2 className="h5 mb-1">{t('backup.title')}</h2>
      {backups.warning && !running && <p className="text-danger fw-semibold mb-0" role="alert">{t('backup.warning')}</p>}
      <dl className="row mb-0">
        <dt className="col-sm-5">{t('backup.lastBackup')}</dt>
        <dd className="col-sm-7">{timeText(backups.backupAt)}</dd>
        <dt className="col-sm-5">{t('backup.lastCopy')}</dt>
        <dd className="col-sm-7">{timeText(backups.lastCopiedAt)}</dd>
      </dl>
      {running ? (
        <div>
          <p id="backup-running" className="mb-2" role="status">{t('backup.running')}</p>
          <div className="progress" role="progressbar" aria-labelledby="backup-running">
            <div className="progress-bar progress-bar-striped progress-bar-animated bg-success w-100" />
          </div>
        </div>
      ) : backups.message && <p className="small text-body-secondary mb-0">{backups.message}</p>}
      {backups.everyDays && (
        <div>
          <label htmlFor="backup-every" className="form-label mb-1">{t('backup.every')}</label>
          <select id="backup-every" className="form-select" style={{ maxWidth: 260 }} disabled={saving} value={backups.everyDays} aria-describedby="backup-every-hint"
            onChange={(e) => change('every', { days: Number(e.target.value) })}>
            {EVERY.map((days) => <option key={days} value={days}>{t(`backup.every.${days}`)}</option>)}
          </select>
          <p id="backup-every-hint" className={`small mb-0 mt-1 ${backups.everyDays > 1 ? 'text-danger' : 'text-body-secondary'}`}>{t('backup.everyHint')}</p>
        </div>
      )}
      {backups.cloud && (
        <div>
          <label htmlFor="backup-cloud" className="form-label mb-1">{t('backup.cloud')}</label>
          <select id="backup-cloud" className="form-select" style={{ maxWidth: 260 }} disabled={saving} value={backups.cloud} aria-describedby="backup-cloud-hint"
            onChange={(e) => change('cloud', { place: e.target.value })}>
            {CLOUD.map((place) => <option key={place} value={place}>{t(`backup.cloud.${place}`)}</option>)}
          </select>
          <p id="backup-cloud-hint" className="small text-body-secondary mb-0 mt-1">{t(backups.cloud === 'none' ? 'backup.cloudHint' : 'backup.cloudOwn')}</p>
          {backups.cloudState && (
            <p className={`small mb-0 mt-1 ${['not-found', 'failed'].includes(backups.cloudState) ? 'text-danger' : 'text-body-secondary'}`} role="status">
              {t(`backup.cloudState.${backups.cloudState}`, { place: t(`backup.cloud.${backups.cloud}`), time: timeText(backups.cloudCopiedAt) })}
            </p>
          )}
        </div>
      )}
      <p className="small text-body-secondary mb-0">{t('backup.howTo')}</p>
      <div>
        <button type="button" className="btn btn-outline-primary px-4" disabled={running} onClick={backUpNow}>
          {t('backup.now')}
        </button>
      </div>
    </div>
  );
}
