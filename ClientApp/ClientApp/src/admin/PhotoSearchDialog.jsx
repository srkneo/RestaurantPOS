import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import DialogHeader from '../ui/DialogHeader';

// Stock food photo picker backed by Pixabay search (IMG1c).
export default function PhotoSearchDialog({ open, initialQuery, itemId, onClose, onPicked, onUnavailable }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [picking, setPicking] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState(null);

  const runSearch = useCallback(async (term) => {
    const clean = term.trim();
    if (clean.length < 2) {
      setHits([]);
      setSearched(false);
      return;
    }
    setLoading(true);
    setError(null);
    setSelectedId(null);
    try {
      const res = await fetch(`/api/admin/menu/photo-search?q=${encodeURIComponent(clean)}`);
      const data = await res.json().catch(() => null);
      if (res.status === 409 && data?.code === 'photos-not-set-up') {
        onUnavailable?.();
        onClose?.();
        return;
      }
      if (!res.ok) {
        setError(data?.message || t('common.error'));
        setHits([]);
        setSearched(true);
        return;
      }
      setHits(Array.isArray(data) ? data.slice(0, 12) : []);
      setSearched(true);
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setLoading(false);
    }
  }, [onClose, onUnavailable, t]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation?.();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const next = (initialQuery ?? '').trim();
    setQuery(next);
    setHits([]);
    setSelectedId(null);
    setError(null);
    setSearched(false);
    if (next.length >= 2) runSearch(next);
  }, [open, initialQuery, runSearch]);

  if (!open) return null;

  const choose = async () => {
    if (!selectedId || !itemId) return;
    setPicking(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/menu/items/${itemId}/photo/pixabay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photoId: selectedId }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 409 && data?.code === 'photos-not-set-up') {
        onUnavailable?.();
        onClose?.();
        return;
      }
      if (!res.ok) {
        setError(data?.message || t('common.error'));
        return;
      }
      onPicked?.(data);
    } catch {
      setError(t('pos.networkError'));
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="pos-overlay">
      <div className="pos-dialog pos-dialog-wide d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="pos-photo-search-title">
        <DialogHeader id="pos-photo-search-title" title={t('menu.photo.searchTitle')} onClose={onClose} />
        <form className="d-flex gap-2" onSubmit={(e) => { e.preventDefault(); runSearch(query); }}>
          <div className="flex-grow-1">
            <label htmlFor="photo-search-input" className="visually-hidden">{t('menu.photo.searchLabel')}</label>
            <input
              id="photo-search-input"
              type="search"
              className="form-control"
              placeholder={t('menu.photo.searchLabel')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-outline-primary" disabled={loading || query.trim().length < 2}>
            {t('menu.photo.searchBtn')}
          </button>
        </form>
        {loading && <p className="pos-hint mb-0">{t('menu.photo.searching')}</p>}
        {error && <p className="text-danger mb-0" role="alert">{error}</p>}
        {!loading && searched && hits.length === 0 && !error && (
          <p className="pos-hint mb-0">{t('menu.photo.empty')}</p>
        )}
        {hits.length > 0 && (
          <div className="pos-photo-grid">
            {hits.map((hit) => (
              <button
                key={hit.id}
                type="button"
                className={`pos-photo-choice${selectedId === hit.id ? ' selected' : ''}`}
                aria-pressed={selectedId === hit.id}
                aria-label={hit.user}
                onClick={() => setSelectedId(hit.id)}
              >
                <img src={hit.thumb} alt={hit.user} />
              </button>
            ))}
          </div>
        )}
        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-1">
          <a href="https://pixabay.com/" target="_blank" rel="noopener noreferrer" className="small text-muted">
            {t('menu.photo.fromPixabay')}
          </a>
          <div className="pos-dialog-actions mt-0">
            <button type="button" className="btn btn-outline-secondary" onClick={onClose}>{t('common.cancel')}</button>
            <button type="button" className="btn btn-primary" disabled={!selectedId || picking} onClick={choose}>
              {t('menu.photo.use')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
