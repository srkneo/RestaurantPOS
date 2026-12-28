import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import StateMessage from '../ui/StateMessage';
import { useToast } from '../ui/ToastContext';
import { RESULTS, countOf, deviceName, failedText, fileOf, needsYou, pickTests } from './manualTests';
import './ManualTestsPage.css';

const URL_ = '/api/platform/tests';
const SHOPS = [['restaurant', 'outletTypes.restaurant'], ['grocery', 'tests.grocery']];
const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r]));
const when = (at) => new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const read = async (url, init) => {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};
const send = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function Line({ got }) {
  const t = useT();
  return <>{[got.result ? t(`tests.${got.result}`) : t('tests.none'), got.by, got.device, got.version && `v${got.version}`, when(got.at)].filter(Boolean).join(' · ')}</>;
}

// One test: what to do, what must come, and the result. A press saves at once; the note is saved when the box is left.
function Test({ test, got, onSave }) {
  const t = useT();
  const [note, setNote] = useState(got?.note ?? '');
  const [older, setOlder] = useState(null);
  useEffect(() => { setNote(got?.note ?? ''); setOlder(null); }, [got]);
  // A press right after typing: leaving the box saves the note and the press saves the result, one after the other, so no button is ever dead.
  const last = useRef(Promise.resolve());
  const save = (result) => { last.current = last.current.then(() => onSave(test.id, result, note)); };
  const result = got?.result ?? '';
  return (
    <article className={`tests-one ${result}`} aria-label={`${test.id} ${test.name}`}>
      <h3 className="h6 mb-2">{test.name} <small className="text-body-secondary fw-normal">{test.id} · {test.kind} · {test.priority}</small></h3>
      <div className="tests-text">
        <div><strong>{t('tests.steps')}</strong><p>{test.steps}</p></div>
        <div><strong>{t('tests.expected')}</strong><p>{test.expected}</p></div>
      </div>
      <div className="tests-buttons" role="group" aria-label={t('tests.result')}>
        {RESULTS.map((r) => (
          <button key={r} type="button" className={`btn btn-outline-secondary ${r}`} aria-pressed={result === r} onClick={() => save(result === r ? '' : r)}>{t(`tests.${r}`)}</button>
        ))}
      </div>
      <textarea className="form-control" rows={note ? 2 : 1} maxLength={1000} aria-label={t('tests.note')} placeholder={t('tests.note')} value={note}
        onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note.trim() !== (got?.note ?? '')) save(result); }} />
      {got && (
        <p className="pos-hint mt-2 mb-0">
          <Line got={got} />{' '}
          {!older && <button type="button" className="btn btn-link btn-sm p-0" onClick={() => read(`${URL_}/${test.id}/history`).then(setOlder, () => setOlder([]))}>{t('tests.history')}</button>}
        </p>
      )}
      {older && <ul className="pos-hint mb-0">{older.map((r) => <li key={r.at}><Line got={r} />{r.note && `: ${r.note}`}</li>)}</ul>}
    </article>
  );
}

function Section({ section, results, open, onSave }) {
  const [shown, setShown] = useState(open);
  const t = useT();
  useEffect(() => setShown(open), [open]);
  const count = countOf([section], results);
  return (
    <details className="pos-card tests-section" open={shown} onToggle={(e) => setShown(e.currentTarget.open)}>
      <summary>
        <span>{section.title}</span>
        <span className="pos-hint">{t('tests.done', { done: count.all - count.none, all: count.all })}{count.Fail > 0 && <b className="text-danger"> · {t('tests.Fail')} {count.Fail}</b>}</span>
      </summary>
      {shown && section.before && <p className="pos-hint tests-before"><b>{t('tests.before')}</b> {section.before}</p>}
      {shown && section.tests.map((test) => <Test key={test.id} test={test} got={results[test.id]} onSave={onSave} />)}
    </details>
  );
}

// TESTS1 (owner, 26 Dec 2026): the manual tests of every version, for any phone or PC. Every device shows the same results.
export default function ManualTestsPage() {
  const t = useT();
  const { showToast } = useToast();
  const [releases, setReleases] = useState(null);
  const [results, setResults] = useState({});
  const [failed, setFailed] = useState(false);
  const [pick, setPick] = useState({ version: null, shop: '', show: '', text: '' });
  const [turn, setTurn] = useState(0);
  const file = useRef(null);

  const loadResults = useCallback(async () => setResults(byId((await read(URL_)).results)), []);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [cases] = await Promise.all([read(`${URL_}/cases`), loadResults()]);
      setReleases(cases);
      // TESTS2 (27 Dec 2026): the page opens with the few tests that need a person; the computer does the rest.
      setPick((now) => (now.version !== null ? now : { ...now, version: cases[0]?.version ?? '', show: cases.some(needsYou) ? 'you' : '' }));
    } catch {
      setFailed(true);
    }
  }, [loadResults]);
  useEffect(() => { load(); }, [load]);
  // Tested on the phone, then back at the PC: the page shows the new results by itself.
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') loadResults().catch(() => {}); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back); };
  }, [loadResults]);

  const save = useCallback(async (id, result, note) => {
    try {
      const got = await read(`${URL_}/${id}`, send('PUT', { result, note, device: deviceName() }));
      setResults((now) => ({ ...now, [id]: got }));
    } catch {
      showToast(t('tests.notSaved'), 'error');
    }
  }, [showToast, t]);

  // A test that has just got its result stays on the screen until something else is picked.
  const wanted = `${JSON.stringify(pick)}${turn}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the results of the moment when something was picked
  const list = useMemo(() => pickTests(releases ?? [], results, { ...pick, version: pick.version ?? '' }), [releases, wanted]);
  if (failed) return <main className="pos-page"><StateMessage kind="error" onRetry={load} /></main>;
  if (!releases) return <main className="pos-page"><StateMessage kind="loading" /></main>;

  const count = countOf(pickTests(releases, results, { version: pick.version ?? '', shop: pick.shop, show: pick.show === 'you' ? 'you' : '' }).flatMap((r) => r.sections), results);
  const set = (key) => (e) => setPick((now) => ({ ...now, [key]: e.target.value }));
  const copy = async () => {
    const text = failedText(releases, results);
    if (!text) { showToast(t('tests.noneFailed')); return; }
    try {
      await navigator.clipboard.writeText(text);
      showToast(t('tests.copied'));
    } catch {
      showToast(t('common.error'), 'error');
    }
  };
  const download = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(fileOf(results), null, 1)], { type: 'application/json' }));
    link.download = 'POS-manual-tests-results.json';
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const bringOld = async (e) => {
    const chosen = e.target.files[0];
    e.target.value = '';
    if (!chosen) return;
    try {
      const { added } = await read(`${URL_}/import`, send('POST', { results: JSON.parse(await chosen.text()).results }));
      await loadResults();
      setTurn((n) => n + 1);
      showToast(t('tests.brought', { count: added }));
    } catch {
      showToast(t('tests.wrongFile'), 'error');
    }
  };
  const few = list.reduce((n, r) => n + r.sections.length, 0) <= 2;
  return (
    <main className="pos-page">
      <div className="pos-page-head"><h1>{t('tests.title')}</h1></div>
      <section className="pos-card p-3 mb-3 d-flex flex-column gap-3">
        <div>
          <p className="mb-2" role="status" data-testid="tests-count">
            <b>{t('tests.done', { done: count.all - count.none, all: count.all })}</b> · {RESULTS.map((r) => `${t(`tests.${r}`)} ${count[r]}`).join(' · ')} · {t('tests.none')} {count.none}
          </p>
          <div className="tests-bar" aria-hidden="true">{RESULTS.map((r) => <span key={r} className={r} style={{ width: `${count.all ? (count[r] / count.all) * 100 : 0}%` }} />)}</div>
        </div>
        <div className="tests-tools">
          <label className="form-label mb-0">{t('tests.version')}
            <select className="form-select" value={pick.version ?? ''} onChange={set('version')}>
              {releases.map((r) => <option key={r.version} value={r.version}>v{r.version} · {r.title}</option>)}
              <option value="">{t('tests.allVersions')}</option>
            </select>
          </label>
          <label className="form-label mb-0">{t('tests.shop')}
            <select className="form-select" value={pick.shop} onChange={set('shop')}>
              <option value="">{t('tests.allShops')}</option>
              {SHOPS.map(([shop, name]) => <option key={shop} value={shop}>{t(name)}</option>)}
            </select>
          </label>
          <label className="form-label mb-0">{t('tests.show')}
            <select className="form-select" value={pick.show} onChange={set('show')}>
              <option value="you">{t('tests.you')}</option>
              <option value="">{t('tests.all')}</option>
              {['none', ...RESULTS].map((r) => <option key={r} value={r}>{t(`tests.${r}`)}</option>)}
            </select>
          </label>
          <label className="form-label mb-0">{t('tests.search')}
            <input type="search" className="form-control" value={pick.text} onChange={set('text')} />
          </label>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-outline-secondary" onClick={copy}>{t('tests.copy')}</button>
          <button type="button" className="btn btn-outline-secondary" onClick={download}>{t('tests.download')}</button>
          <button type="button" className="btn btn-outline-secondary" onClick={() => file.current.click()}>{t('tests.bring')}</button>
          <input ref={file} type="file" accept=".json" hidden aria-label={t('tests.bring')} onChange={bringOld} />
        </div>
      </section>
      {pick.show === 'you' && <p className="pos-hint">{t('tests.youHint')}</p>}
      {list.length === 0 && <StateMessage kind="empty" message={t(pick.show === 'you' && !pick.text.trim() ? 'tests.youNone' : 'tests.nothing')} />}
      {list.map((release) => (
        <section key={release.version} className="mb-4">
          <h2 className="h5">v{release.version} · {release.title} <small className="text-body-secondary fw-normal">{release.date}</small></h2>
          <div className="d-flex flex-column gap-2">
            {release.sections.map((s) => <Section key={`${s.title}-${wanted}`} section={s} results={results} open={few || pick.show !== '' || pick.text.trim() !== ''} onSave={save} />)}
          </div>
        </section>
      ))}
    </main>
  );
}
