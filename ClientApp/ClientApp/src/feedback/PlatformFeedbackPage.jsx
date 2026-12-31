import React, { useCallback, useEffect, useState } from 'react';
import { whatsAppLink } from '../about/about';
import { outletTypeName } from '../admin/outletTypeName';
import { useT } from '../i18n/I18nContext';
import FormDialog from '../ui/FormDialog';
import StateMessage from '../ui/StateMessage';
import { useToast } from '../ui/ToastContext';
import { Field, readErrors, send } from '../ui/forms';
import { KINDS, MAX_TEXT, STATES, StateBadge, when } from './feedback';

// FEED1 (owner, 25 Dec 2026): platform login > Feedback. Everything the users of the software wrote, with who, where and which
// version. One line opens with all of it; there the state is set and the answer is written that the business reads.
export default function PlatformFeedbackPage() {
  const t = useT();
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState({ status: '', kind: '', q: '' });
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState({ status: 'new', answer: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => v.trim() !== '')).toString();
    try {
      const res = await fetch(`/api/platform/feedback${query && `?${query}`}`);
      setFailed(!res.ok);
      if (res.ok) setData(await res.json());
    } catch {
      setFailed(true);
    }
  }, [filter]);
  useEffect(() => {
    const timer = setTimeout(load, filter.q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, filter.q]);

  const show = (line) => {
    setError(null);
    setForm({ status: line.status, answer: line.answer ?? '' });
    setOpen(line);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await send(`/api/platform/feedback/${open.id}`, 'PUT', form);
      if (res.ok) {
        showToast(t('feed.saved'));
        setOpen(null);
        load();
      } else setError((await readErrors(res)).general || t('common.error'));
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const type = (line) => (line.businessType ? outletTypeName(t, line.businessType, line.businessType) : '');
  const edition = (line) => t({ 'shop-pc': 'feed.shopPc', phone: 'feed.phoneApp' }[line.edition] ?? 'feed.web');
  const role = (line) => (line.role ? t(`role.${line.role}`) : '');
  const phoneLink = open?.phone ? whatsAppLink(open.phone) : null;
  const all = data ? data.new + data.work + data.done : 0;
  const counts = { '': all, new: data?.new, work: data?.work, done: data?.done };
  const choose = (key) => (e) => setFilter({ ...filter, [key]: e.target.value });

  return (
    <main className="pos-page">
      <div className="pos-page-head"><h1>{t('feed.platformTitle')}</h1></div>
      <div className="d-flex flex-wrap gap-3 align-items-end mb-3">
        <div className="d-flex flex-wrap gap-2" role="group" aria-label={t('feed.state')}>
          {['', ...STATES].map((s) => (
            <button key={s || 'all'} type="button" aria-pressed={filter.status === s} className={`btn btn-sm px-3 ${filter.status === s ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setFilter({ ...filter, status: s })}>{t(s ? `feed.state.${s}` : 'feed.all')} ({counts[s] ?? 0})</button>
          ))}
        </div>
        <div>
          <label className="form-label mb-1" htmlFor="feed-filter-kind">{t('feed.kind')}</label>
          <select id="feed-filter-kind" className="form-select" value={filter.kind} onChange={choose('kind')}>
            <option value="">{t('feed.all')}</option>
            {KINDS.map((k) => <option key={k} value={k}>{t(`feed.kind.${k}`)}</option>)}
          </select>
        </div>
        <div className="flex-grow-1" style={{ maxWidth: 320 }}>
          <label className="form-label mb-1" htmlFor="feed-filter-q">{t('feed.search')}</label>
          <input id="feed-filter-q" type="search" className="form-control" value={filter.q} onChange={choose('q')} />
        </div>
      </div>
      {failed && <StateMessage kind="error" onRetry={load} />}
      {!failed && !data && <StateMessage kind="loading" />}
      {!failed && data?.lines.length === 0 && <StateMessage kind="empty" message={t(all === 0 ? 'feed.empty' : 'feed.noMatch')} />}
      {!failed && data?.lines.length > 0 && (
        <div className="pos-card table-responsive pos-cards-wrap">
          <table className="table align-middle pos-cards-table">
            <thead><tr>{['when', 'kind', 'text', 'business', 'person', 'where', 'state'].map((c) => <th key={c}>{t(`feed.${c}`)}</th>)}<th aria-label={t('feed.open')} /></tr></thead>
            <tbody>
              {data.lines.map((line) => (
                <tr key={line.id}>
                  <td className="text-nowrap" data-label={t('feed.when')}>{when(line.createdAt)}</td>
                  <td data-label={t('feed.kind')}>{t(`feed.kind.${line.kind}`)}</td>
                  <td className="pos-wrap-cell" data-label={t('feed.text')} style={{ minWidth: 220, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{line.text.length > 160 ? `${line.text.slice(0, 160)}…` : line.text}</td>
                  <td className="pos-wrap-cell" data-label={t('feed.business')}><span><strong>{line.business || '–'}</strong><small className="d-block text-body-secondary">{type(line)}</small></span></td>
                  <td className="pos-wrap-cell" data-label={t('feed.person')}><span>{line.userName || '–'}<small className="d-block text-body-secondary">{[role(line), line.phone].filter(Boolean).join(' · ')}</small></span></td>
                  <td className="pos-wrap-cell" data-label={t('feed.where')}><small>{[line.page, line.version, edition(line)].filter(Boolean).join(' · ')}</small></td>
                  <td data-label={t('feed.state')}><StateBadge status={line.status} /></td>
                  <td className="pos-cards-actions-cell text-end"><button type="button" className="btn btn-outline-secondary btn-sm px-3" onClick={() => show(line)}>{t('feed.open')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <FormDialog open={open !== null} title={open ? `${t(`feed.kind.${open.kind}`)}: ${open.business || '–'}` : ''} submitLabel={t('feed.save')} busy={busy} error={error} size="wide"
        onCancel={() => setOpen(null)} onSubmit={save}>
        {open && (
          <>
            <p className="mb-0 border rounded p-2 bg-body-tertiary" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{open.text}</p>
            <dl className="row mb-0 small">
              {[['when', when(open.createdAt)], ['business', [open.business, type(open), open.tenantId ? `#${open.tenantId}` : t('feed.licence', { id: open.licenceId })].filter(Boolean).join(' · ')],
                ['person', [open.userName, role(open)].filter(Boolean).join(' · ')], ['phone', open.phone], ['where', open.page], ['version', `${open.version} · ${edition(open)}`],
                ['language', t(`feed.lang.${open.language}`)], ['device', open.device]].filter(([, v]) => v).map(([k, v]) => (
                <React.Fragment key={k}><dt className="col-sm-3">{t(`feed.${k}`)}</dt><dd className="col-sm-9 mb-1" style={{ overflowWrap: 'anywhere' }}>{v}</dd></React.Fragment>
              ))}
            </dl>
            {phoneLink && <div><a className="btn btn-outline-success btn-sm" href={phoneLink} target="_blank" rel="noopener noreferrer">{t('feed.whatsApp')}</a></div>}
            <Field id="feed-status" label={t('feed.state')}>
              <select id="feed-status" className="form-select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {STATES.map((s) => <option key={s} value={s}>{t(`feed.state.${s}`)}</option>)}
              </select>
            </Field>
            <Field id="feed-answer" label={t('feed.answerLabel')} hint={t('feed.answerHint')}>
              <textarea id="feed-answer" className="form-control" rows={3} maxLength={MAX_TEXT} value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} />
            </Field>
          </>
        )}
      </FormDialog>
    </main>
  );
}
