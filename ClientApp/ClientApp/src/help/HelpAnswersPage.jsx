import React, { useCallback, useEffect, useState } from 'react';
import { outletTypeName } from '../admin/outletTypeName';
import { useI18n, useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import { useToast } from '../ui/ToastContext';
import { parseServerDate } from '../ui/format';
import { Field, readErrors, send } from '../ui/forms';
import { toAnswer } from './helpAdded';
import HelpAiCard from './HelpAiCard';
import { Steps } from './HelpPanel';

// HELP1c: platform login > "Questions without an answer". What shops asked and Help could not answer, most asked first, and the
// answers that are written here. An answer works in every shop without a new version.
const LANGS = ['en', 'gu', 'hi'];
const EMPTY = { id: '', q: { en: '', gu: '', hi: '' }, words: '', steps: { en: '', gu: '', hi: '' }, types: [], question: null };
const when = (value) => {
  const date = parseServerDate(value);
  return date ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date) : '';
};
const linesOf = (text) => text.split('\n').map((l) => l.trim().replaceAll('->', '→')).filter(Boolean);
// "How do I print a bill?" becomes "how-do-i-print-a-bill"; the short name can be changed before the first save.
export const shortName = (text) => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '');
const toForm = ({ id, answer }) => ({
  id, q: { en: answer.q.en ?? '', gu: answer.q.gu ?? '', hi: answer.q.hi ?? '' }, words: answer.words ?? '',
  steps: Object.fromEntries(LANGS.map((l) => [l, (answer.steps[l] ?? []).join('\n')])), types: answer.types ?? [], question: null,
});
const toBody = (form) => ({
  q: form.q, words: form.words, types: form.types, steps: Object.fromEntries(LANGS.map((l) => [l, linesOf(form.steps[l])])),
});

function AnswerForm({ start, isNew, types, onSaved, onClose }) {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const [form, setForm] = useState(start);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const id = isNew && !form.id ? shortName(form.q.en) : form.id;
  const preview = toAnswer({ id: id || 'x', ...toBody(form) });
  const set = (part, l) => (e) => setForm({ ...form, [part]: { ...form[part], [l]: e.target.value } });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const res = await send(`/api/platform/help/answers/${encodeURIComponent(id || '-')}`, 'PUT', { answer: toBody(form), on: true, question: form.question });
      if (res.ok) {
        showToast(t('helpAnswers.saved'));
        onSaved();
      } else setErrors(await readErrors(res));
    } catch {
      setErrors({ general: t('common.error') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="pos-card d-flex flex-column gap-3" onSubmit={save} noValidate aria-labelledby="help-form-title">
      <h2 id="help-form-title" className="h5 mb-0">{t(isNew ? 'helpAnswers.new' : 'helpAnswers.change')}</h2>
      {form.question && <p className="mb-0">{t('helpAnswers.asked')} <strong>{form.question}</strong></p>}
      {LANGS.map((l) => (
        <fieldset key={l} className="d-flex flex-column gap-2">
          <legend className="h6 mb-0">{t(`helpAnswers.lang.${l}`)}</legend>
          <Field id={`help-q-${l}`} label={t('helpAnswers.question')} error={errors[`q.${l}`]}>
            <input id={`help-q-${l}`} className="form-control" maxLength={150} value={form.q[l]} onChange={set('q', l)} />
          </Field>
          <Field id={`help-steps-${l}`} label={t('helpAnswers.steps')} hint={l === 'en' ? t('helpAnswers.stepsHint') : t('helpAnswers.emptyHint')} error={errors[`steps.${l}`]}>
            <textarea id={`help-steps-${l}`} className="form-control" rows={l === 'en' ? 5 : 3} value={form.steps[l]} onChange={set('steps', l)} />
          </Field>
        </fieldset>
      ))}
      <Field id="help-words" label={t('helpAnswers.words')} hint={t('helpAnswers.wordsHint')} error={errors.words}>
        <input id="help-words" className="form-control" maxLength={1000} value={form.words} onChange={(e) => setForm({ ...form, words: e.target.value })} />
      </Field>
      <fieldset>
        <legend className="form-label fs-6">{t('helpAnswers.types')}</legend>
        <p className="pos-hint">{t('helpAnswers.typesHint')}</p>
        <div className="d-flex flex-wrap gap-3">
          {types.map((type) => (
            <label key={type.key} className="form-check">
              <input type="checkbox" className="form-check-input" checked={form.types.includes(type.key)}
                onChange={(e) => setForm({ ...form, types: e.target.checked ? [...form.types, type.key] : form.types.filter((x) => x !== type.key) })} />
              {outletTypeName(t, type.key, type.name)}
            </label>
          ))}
        </div>
        {errors.types && <div className="invalid-feedback d-block">{errors.types}</div>}
      </fieldset>
      <Field id="help-id" label={t('helpAnswers.id')} hint={t('helpAnswers.idHint')} error={errors.id}>
        <input id="help-id" className="form-control" maxLength={50} value={id} disabled={!isNew} onChange={(e) => setForm({ ...form, id: e.target.value })} />
      </Field>
      <section aria-labelledby="help-preview">
        <h3 id="help-preview" className="h6">{t('helpAnswers.preview')}</h3>
        {preview ? <><p className="fw-semibold mb-1">{preview.q[lang]}</p><Steps answer={preview} /></> : <p className="pos-hint mb-0">{t('helpAnswers.previewEmpty')}</p>}
      </section>
      {errors.general && <p className="text-danger mb-0" role="alert">{errors.general}</p>}
      <div className="d-flex gap-2">
        <button type="submit" className="btn btn-primary px-4" disabled={busy}>{t('helpAnswers.save')}</button>
        <button type="button" className="btn btn-outline-secondary" onClick={onClose}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

function QuestionTable({ rows, onAnswer, onRemove }) {
  const t = useT();
  if (rows.length === 0) return <StateMessage message={t('helpAnswers.noQuestions')} />;
  return (
    <div className="table-responsive">
      <table className="table align-middle">
        <thead><tr><th>{t('helpAnswers.question')}</th><th className="text-end">{t('helpAnswers.times')}</th><th className="text-end">{t('helpAnswers.shops')}</th><th>{t('helpAnswers.where')}</th><th>{t('helpAnswers.last')}</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.text}>
              <td>{r.text}{r.answerId && <small className="d-block text-body-secondary">{t('helpAnswers.didNotHelp')} {r.answerId}</small>}</td>
              <td className="text-end">{r.count}</td>
              <td className="text-end">{r.shops}</td>
              <td><small>{[r.languages, r.pages, r.versions].map((x) => x.join(', ')).filter(Boolean).join(' · ')}</small></td>
              <td><small>{when(r.lastAt)}</small></td>
              <td className="text-nowrap">
                <button type="button" className="btn btn-primary btn-sm me-2" onClick={() => onAnswer(r)}>{t('helpAnswers.answer')}</button>
                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => onRemove(r)}>{t('helpAnswers.remove')}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function HelpAnswersPage() {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [questions, answers, log, types] = await Promise.all(['help/questions', 'help/answers', 'help/log?take=50', 'outlet-types'].map(async (path) => {
        const res = await fetch(`/api/platform/${path}`);
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      }));
      setData({ questions, answers, log, types: types.types ?? [] });
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (work) => {
    try {
      const res = await work();
      if (!res.ok) throw new Error(String(res.status));
      await load();
    } catch {
      showToast(t('common.error'), 'error');
    }
  };
  const answerIt = (row) => {
    const known = data.answers.find((a) => a.id === row.answerId);
    setForm({ isNew: !known, start: known ? { ...toForm(known), question: row.text } : { ...EMPTY, q: { ...EMPTY.q, [row.languages[0] ?? 'en']: row.text }, question: row.text } });
  };
  const turn = (row) => act(() => send(`/api/platform/help/answers/${row.id}`, 'PUT', { answer: row.answer, on: !row.on }));

  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('helpAnswers.title')}</h1>
        {data && !form && <button type="button" className="btn btn-primary" onClick={() => setForm({ isNew: true, start: EMPTY })}>{t('helpAnswers.new')}</button>}
      </div>
      <p className="text-body-secondary">{t('helpAnswers.intro')}</p>
      {!data && !failed && <StateMessage kind="loading" />}
      {failed && <StateMessage kind="error" onRetry={load} />}
      {data && form && <AnswerForm key={form.start.id + form.start.question} start={form.start} isNew={form.isNew} types={data.types} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}
      {data && !form && (
        <div className="d-flex flex-column gap-4">
          <QuestionTable rows={data.questions} onAnswer={answerIt} onRemove={(r) => act(() => send('/api/platform/help/questions/remove', 'POST', { text: r.text }))} />
          <section className="pos-card" aria-labelledby="help-added">
            <h2 id="help-added" className="h5">{t('helpAnswers.added')}</h2>
            {data.answers.length === 0 ? <p className="pos-hint mb-0">{t('helpAnswers.noAnswers')}</p> : (
              <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
                {data.answers.map((a) => (
                  <li key={a.id} className="d-flex flex-wrap align-items-center gap-2">
                    <span className="flex-grow-1">{a.answer.q.en}<small className="d-block text-body-secondary">{a.id} · {t(a.on ? 'helpAnswers.on' : 'helpAnswers.off')} · {a.changedBy} · {when(a.changedAt)}</small></span>
                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setForm({ isNew: false, start: toForm(a) })}>{t('helpAnswers.edit')}</button>
                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => turn(a)}>{t(a.on ? 'helpAnswers.switchOff' : 'helpAnswers.switchOn')}</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <HelpAiCard />
          {data.log.length > 0 && (
            <section className="pos-card" aria-labelledby="help-log">
              <h2 id="help-log" className="h5">{t('helpAnswers.log')}</h2>
              <ul className="list-unstyled mb-0">
                {data.log.map((l) => <li key={l.id}><small>{when(l.createdAt)} · {l.by} · {t(`activity.action.${l.action}`)} · {l.entityId}</small></li>)}
              </ul>
            </section>
          )}
        </div>
      )}
    </main>
  );
}
