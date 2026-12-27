import React, { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import { useToast } from '../ui/ToastContext';
import { Field, readErrors, send } from '../ui/forms';

const URL = '/api/platform/help/ai';
const numbers = ['dollarsIn', 'dollarsOut', 'questionsPerDay', 'dollarsPerMonth'];

// HELP2, platform login: the AI helper of the website. Off until the owner switches it on here; the limits keep the cost small.
export default function HelpAiCard() {
  const t = useT();
  const { showToast } = useToast();
  const [form, setForm] = useState(null);
  const [failed, setFailed] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(null);
  const [test, setTest] = useState(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch(URL);
      if (!res.ok) throw new Error(String(res.status));
      setForm(await res.json());
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });
  const setModel = (e) => {
    const known = form.models.find((m) => m.id === e.target.value);
    setForm({ ...form, model: e.target.value, ...(known && { dollarsIn: known.dollarsIn, dollarsOut: known.dollarsOut }) });
  };
  const save = async (e) => {
    e.preventDefault();
    setBusy('save');
    setErrors({});
    try {
      const res = await send(URL, 'PUT', { on: form.on, model: form.model, ...Object.fromEntries(numbers.map((n) => [n, Number(form[n])])) });
      if (res.ok) {
        setForm(await res.json());
        showToast(t('helpAi.saved'));
      } else setErrors(await readErrors(res));
    } catch {
      setErrors({ general: t('common.error') });
    } finally {
      setBusy(null);
    }
  };
  const tryIt = async () => {
    setBusy('test');
    setTest(null);
    try {
      const res = await send(`${URL}/test`, 'POST', {});
      setTest(res.ok ? await res.json() : { problem: String(res.status) });
    } catch {
      setTest({ problem: t('common.error') });
    } finally {
      setBusy(null);
    }
  };

  if (failed) return <StateMessage kind="error" onRetry={load} />;
  if (!form) return null;
  const number = (name, step) => (
    <Field id={`help-ai-${name}`} label={t(`helpAi.${{ questionsPerDay: 'perDay', dollarsPerMonth: 'perMonth' }[name] ?? name}`)} error={errors[name.toLowerCase()]}>
      <input id={`help-ai-${name}`} type="number" min="0" step={step} className="form-control" value={form[name]} onChange={set(name)} />
    </Field>
  );
  return (
    <form className="pos-card d-flex flex-column gap-3" onSubmit={save} noValidate aria-labelledby="help-ai-title">
      <h2 id="help-ai-title" className="h5 mb-0">{t('helpAi.title')}</h2>
      <p className="pos-hint mb-0">{t('helpAi.intro')}</p>
      <label className="form-check form-switch fw-semibold">
        <input type="checkbox" role="switch" className="form-check-input" checked={form.on} onChange={(e) => setForm({ ...form, on: e.target.checked })} />
        {t('helpAi.on')}
      </label>
      <Field id="help-ai-model" label={t('helpAi.model')} hint={t('helpAi.modelHint')} error={errors.model}>
        <input id="help-ai-model" className="form-control" list="help-ai-models" maxLength={100} value={form.model} onChange={setModel} />
      </Field>
      <datalist id="help-ai-models">{form.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>
      {number('questionsPerDay', 1)}
      {number('dollarsPerMonth', 1)}
      {number('dollarsIn', 0.01)}
      {number('dollarsOut', 0.01)}
      <p className="mb-0" data-testid="help-ai-month">{t('helpAi.month', { questions: form.month.questions, shops: form.month.shops, dollars: form.month.dollars.toFixed(2) })}</p>
      {errors.general && <p className="text-danger mb-0" role="alert">{errors.general}</p>}
      <div className="d-flex gap-2">
        <button type="submit" className="btn btn-primary px-4" disabled={busy !== null}>{t('helpAi.save')}</button>
        <button type="button" className="btn btn-outline-secondary" disabled={busy !== null} onClick={tryIt}>{t('helpAi.test')}</button>
      </div>
      {busy === 'test' && <p className="pos-hint mb-0" role="status">{t('helpAi.testing')}</p>}
      {test && (
        <p className="mb-0" role="status">
          {test.works ? t(test.right ? 'helpAi.testRight' : 'helpAi.testWrong', { seconds: test.seconds }) : t('helpAi.testFailed', { problem: test.problem })}
        </p>
      )}
    </form>
  );
}
