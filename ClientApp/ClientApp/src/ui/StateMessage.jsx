import React, { useEffect } from 'react';
import { useT } from '../i18n/I18nContext';
import { askForCheck, useServerAway } from '../offline/serverReach';

// One look for loading, empty and error states: <StateMessage kind="loading|empty|error" onRetry={...} />
export default function StateMessage({ kind = 'empty', message, onRetry }) {
  const t = useT();
  const away = useServerAway();
  // OFFTXT1: without a connection the page says so, instead of "Something went wrong".
  useEffect(() => { if (kind === 'error') askForCheck(); }, [kind]);
  const error = away ? t('offline.page') : t('common.error');
  const fallback = kind === 'loading' ? t('common.loading') : kind === 'error' ? error : t('common.empty');
  return (
    <div className={`pos-state pos-state-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {kind === 'loading' && <div className="spinner-border" aria-hidden="true" />}
      <p className="mb-0">{message ?? fallback}</p>
      {kind === 'error' && onRetry && (
        <button type="button" className="btn btn-outline-secondary" onClick={onRetry}>{t('common.retry')}</button>
      )}
    </div>
  );
}
