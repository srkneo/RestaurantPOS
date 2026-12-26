import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { useCapabilities } from '../CapabilityContext';
import { useI18n } from '../i18n/I18nContext';
import useLicenceRequired from '../licence/useLicenceRequired';
import DialogHeader from '../ui/DialogHeader';
import Icon from '../ui/Icon';
import { loadAbout, telLink } from '../about/about';
import { search } from './helpSearch';
import { maySee, pageOf } from './helpRules';
import { loadHelp, pageBonus, questionsFor, refreshHelp } from './helpData';
import { supportLink, supportText } from './helpMessage';
import { keepQuestion, sendWaiting } from './helpQuestions';
import { pageWay, stepsOf } from './helpSteps';

const inLanguage = (texts, lang) => texts[lang] || texts.en;

export function Steps({ answer }) {
  const { lang, t } = useI18n();
  return (
    <ul className="help-steps">
      {stepsOf(answer, lang, t).map((parts) => (
        <li key={parts.map((p) => p.text).join('')}>{parts.map((p, n) => (p.bold ? <strong key={`${n}-${p.text}`}>{p.text}</strong> : p.text))}</li>
      ))}
    </ul>
  );
}

// The support line of the seller. Without internet only the phone; what is not set up is not shown.
function Support({ question, page }) {
  const { t } = useI18n();
  const [about, setAbout] = useState(null);
  useEffect(() => {
    let alive = true;
    loadAbout().then((data) => { if (alive) setAbout(data); });
    return () => { alive = false; };
  }, []);
  const chat = about && navigator.onLine !== false ? supportLink(about.whatsApp, supportText(t, { question, page, version: about.version })) : null;
  if (!about?.phone && !chat) return null;
  return (
    <div className="help-support">
      {chat && <a className="btn btn-primary" href={chat} target="_blank" rel="noopener noreferrer">{t('helpBox.whatsApp')}</a>}
      {about.phone && <a className="btn btn-outline-secondary" href={telLink(about.phone)}>{t('helpBox.call', { phone: about.phone })}</a>}
    </div>
  );
}

function Questions({ list, active, onMark, onOpen, label }) {
  const { lang } = useI18n();
  return (
    <ul id="help-list" className="help-list" role="listbox" aria-label={label}>
      {list.map((a, n) => (
        <li key={a.id} id={`help-q-${n}`} role="option" aria-selected={n === active} className={n === active ? 'active' : undefined} onMouseMove={() => onMark(n)} onClick={() => onOpen(a)}>
          {inLanguage(a.q, lang)}
        </li>
      ))}
    </ul>
  );
}

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), [tabindex="0"]';

export default function HelpPanel({ start, onClose }) {
  const { lang, t } = useI18n();
  const auth = useAuth();
  const { keys, has } = useCapabilities();
  const pc = useLicenceRequired();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const box = useRef(null);
  const input = useRef(null);
  const title = useRef(null);
  const [help, setHelp] = useState(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [mark, setMark] = useState(0);
  const [answer, setAnswer] = useState(start);
  const [verdict, setVerdict] = useState(null);

  const load = () => {
    setFailed(false);
    loadHelp().then(setHelp, () => setFailed(true));
  };
  useEffect(() => {
    let alive = true;
    loadHelp().then((data) => {
      if (!alive) return;
      setHelp(data);
      sendWaiting();
      refreshHelp().then((newer) => { if (alive && newer) setHelp(newer); }, () => {});
    }, () => { if (alive) setFailed(true); });
    input.current?.focus();
    return () => { alive = false; };
  }, []);

  const who = useMemo(() => ({ roles: auth?.user?.roles ?? [], keys, has, pc, path: pathname }), [auth, keys, has, pc, pathname]);
  const may = useMemo(() => {
    const known = new Map();
    return (a) => {
      if (!known.has(a.id)) known.set(a.id, maySee(a, who));
      return known.get(a.id);
    };
  }, [who]);
  const asked = text.trim() !== '';
  const found = useMemo(() => {
    if (!help) return [];
    return asked ? search(help.index, text, { may, bonus: pageBonus(pathname), limit: 6 }) : questionsFor(help, pathname, may);
  }, [help, text, asked, may, pathname]);
  const list = asked ? found.slice(0, 5) : found;
  // A question that found nothing is kept once, when the person stops typing it for a moment and later closes Help or asks us.
  const none = help && asked && !answer && list.length === 0 ? text : null;
  const unanswered = useRef(null);
  useEffect(() => {
    if (none === null) return undefined;
    const wait = setTimeout(() => { unanswered.current = { text: none, language: lang, page: pathname }; }, 1500);
    return () => clearTimeout(wait);
  }, [none, lang, pathname]);
  useEffect(() => () => { if (unanswered.current) keepQuestion(unanswered.current); }, []);
  const active = Math.min(mark, list.length - 1);

  const read = (a) => {
    if (!a) return;
    setAnswer(a);
    setVerdict(null);
    setTimeout(() => title.current?.focus(), 0);
  };
  const toList = () => {
    setAnswer(null);
    setTimeout(() => input.current?.focus(), 0);
  };
  const didNotHelp = () => {
    setVerdict('no');
    keepQuestion({ text: asked ? text : answer.q.en, language: lang, page: pathname, answerId: answer.id });
  };
  const openPage = () => {
    navigate(page);
    onClose(answer);
  };
  // The keys of the page behind (the POS, the bill window) do not hear what is typed here, and Tab stays in the panel.
  const onKeyDown = (e) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab') {
      const all = [...box.current.querySelectorAll(FOCUSABLE)];
      const at = all.indexOf(document.activeElement);
      if (e.shiftKey ? at <= 0 : at === all.length - 1) {
        e.preventDefault();
        all[e.shiftKey ? all.length - 1 : 0].focus();
      }
    }
  };
  const onBoxKey = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') setMark(list.length ? (active + 1) % list.length : 0);
    else if (e.key === 'ArrowUp') setMark(list.length ? (active - 1 + list.length) % list.length : 0);
    else if (e.key === 'Enter') {
      if (none !== null) unanswered.current = { text: none, language: lang, page: pathname };
      read(list[active]);
    }
    else return;
    e.preventDefault();
  };

  const others = (asked ? found : questionsFor(help ?? { pageQuestions: { '*': [] }, byId: new Map() }, pathname, may)).filter((a) => a.id !== answer?.id).slice(0, 3);
  const here = pageWay(pathname, t).at(-1);
  const page = answer && pageOf(answer, who);
  return (
    <div className="help-back" role="presentation" onClick={() => onClose()}>
      <div ref={box} className="help-panel" role="dialog" aria-modal="true" aria-labelledby="help-box-title" onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <DialogHeader id="help-box-title" title={t('helpBox.title')} onClose={() => onClose()} />
        <input ref={input} id="help-question" className="form-control" role="combobox" aria-expanded={!answer && list.length > 0} aria-controls="help-list" aria-autocomplete="list" aria-label={t('helpBox.ask')}
          aria-activedescendant={!answer && active >= 0 ? `help-q-${active}` : undefined} placeholder={t('helpBox.ask')} autoComplete="off" maxLength={200} value={text}
          onChange={(e) => { setText(e.target.value); setMark(0); setAnswer(null); }} onKeyDown={onBoxKey} />
        {failed && (
          <div role="alert">
            <p className="mb-2">{t('helpBox.notLoaded')}</p>
            <button type="button" className="btn btn-outline-secondary" onClick={load}>{t('common.retry')}</button>
          </div>
        )}
        {!help && !failed && <p className="pos-hint mb-0" role="status">{t('common.loading')}</p>}
        {help && !answer && list.length > 0 && (
          <>
            <p className="help-label">{t(asked ? 'helpBox.found' : 'helpBox.often')}</p>
            <Questions list={list} active={active} onMark={setMark} onOpen={read} label={t(asked ? 'helpBox.found' : 'helpBox.often')} />
          </>
        )}
        {help && !answer && asked && list.length === 0 && (
          <div role="status">
            <p className="fw-semibold mb-1">{t('helpBox.none')}</p>
            <p className="pos-hint">{t('helpBox.noneHint')}</p>
            <Support question={text} page={here} />
          </div>
        )}
        {answer && (
          <article className="help-answer" aria-labelledby="help-answer-title">
            <button type="button" className="btn btn-link help-return" onClick={toList}><Icon name="chevron-left" />{t('helpBox.back')}</button>
            <h3 id="help-answer-title" ref={title} tabIndex={-1}>{inLanguage(answer.q, lang)}</h3>
            <Steps answer={answer} />
            {page && (
              <button type="button" className="btn btn-primary" onClick={openPage}>
                {t('helpBox.openPage', { page: pageWay(page, t).at(-1) })}
              </button>
            )}
            <div className="help-verdict">
              {verdict === null && (
                <>
                  <span>{t('helpBox.helped')}</span>
                  <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setVerdict('yes')}>{t('helpBox.yes')}</button>
                  <button type="button" className="btn btn-outline-secondary btn-sm" onClick={didNotHelp}>{t('helpBox.no')}</button>
                </>
              )}
              {verdict === 'yes' && <span role="status">{t('helpBox.thanks')}</span>}
            </div>
            {verdict === 'no' && (
              <div role="status">
                {others.length > 0 && <p className="help-label">{t('helpBox.others')}</p>}
                <ul className="help-others">
                  {others.map((a) => <li key={a.id}><button type="button" className="btn btn-link" onClick={() => read(a)}>{inLanguage(a.q, lang)}</button></li>)}
                </ul>
                <Support question={asked ? text : inLanguage(answer.q, lang)} page={here} />
              </div>
            )}
          </article>
        )}
      </div>
    </div>
  );
}
