import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { useCapabilities } from '../CapabilityContext';
import { useI18n } from '../i18n/I18nContext';
import useLicenceRequired from '../licence/useLicenceRequired';
import DialogHeader from '../ui/DialogHeader';
import Icon from '../ui/Icon';
import { loadAbout, telLink } from '../about/about';
import { isKnown, search, wordsOf } from './helpSearch';
import { aiTitles, askAi } from './helpAi';
import { maySee, pageOf } from './helpRules';
import { loadHelp, pageBonus, questionsFor, refreshHelp } from './helpData';
import { supportLink, supportText } from './helpMessage';
import ChangeCard from './change/ChangeCard';
import ChangeList from './change/ChangeList';
import { changeText } from './change/changeData';
import { asksForList, mayChange, readChange } from './change/changeParse';
import CommandList from './commands/CommandList';
import { askOf, commandsFor, hintOf, maySend, needsMore, readCommand, startOf } from './commands/commandRead';
import FeedbackCard from './feedback/FeedbackCard';
import { LONGEST, readFeedback } from './feedback/feedbackRead';
import { keepQuestion, sendWaiting } from './helpQuestions';
import { pageWay, stepsOf } from './helpSteps';
import LookCard from './look/LookCard';
import { askText } from './look/lookData';
import { mayLook, readLook } from './look/lookParse';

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

// The support line of the seller. Without internet only the phone; what is not set up is not shown. onSend: the question can go to us
// from here, after a card and Yes (HELP5).
function Support({ question, page, onSend }) {
  const { t } = useI18n();
  const [about, setAbout] = useState(null);
  useEffect(() => {
    let alive = true;
    loadAbout().then((data) => { if (alive) setAbout(data); });
    return () => { alive = false; };
  }, []);
  const chat = about && navigator.onLine !== false ? supportLink(about.whatsApp, supportText(t, { question, page, version: about.version })) : null;
  if (!about?.phone && !chat && !onSend) return null;
  return (
    <div className="help-support">
      {chat && <a className="btn btn-primary" href={chat} target="_blank" rel="noopener noreferrer">{t('helpBox.whatsApp')}</a>}
      {about?.phone && <a className="btn btn-outline-secondary" href={telLink(about.phone)}>{t('helpBox.call', { phone: about.phone })}</a>}
      {onSend && <button type="button" className="btn btn-outline-secondary" onClick={onSend}>{t('helpFeedback.send')}</button>}
    </div>
  );
}

// HELPTYPE1: under "no answer yet" stand the questions that people ask most, so nobody looks at an empty box.
function Often({ list, onOpen }) {
  const { lang, t } = useI18n();
  if (list.length === 0) return null;
  return (
    <div className="help-often">
      <p className="help-label">{t('helpBox.often')}</p>
      <ul>{list.map((a) => <li key={a.id}><button type="button" className="btn btn-link" onClick={() => onOpen(a)}>{inLanguage(a.q, lang)}</button></li>)}</ul>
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

// HELP2: what the AI helper said. It chose an answer of ours (then the answer itself is open), asks back, or found none.
function AiSays({ pick, may, help, onOpen, onSend, question, page, near }) {
  const { lang, t } = useI18n();
  if (pick.busy) return <p className="pos-hint mb-0" role="status">{t('helpAi.busy')}</p>;
  if (pick.none) {
    return (
      <div role="status">
        <p className="fw-semibold mb-1">{t('helpBox.none')}</p>
        <Support question={question} page={page} onSend={onSend} />
        {near && <p className="help-label mt-3">{t('helpBox.others')}</p>}
      </div>
    );
  }
  return (
    <fieldset className="help-ask">
      <legend className="fs-6 fw-semibold">{inLanguage(pick.ask.q, lang)}</legend>
      {pick.options.map((o) => ({ ...o, answer: help.byId.get(o.id) })).filter((o) => may(o.answer)).map((o, n) => (
        <button key={o.id} type="button" className="btn btn-outline-secondary" ref={n === 0 ? (b) => b?.focus() : undefined} onClick={() => onOpen(o.answer)}>{inLanguage(o.label, lang)}</button>
      ))}
    </fieldset>
  );
}

// HELP4: who may change something from here; each change has its own roles (changeParse.js).
const CHANGERS = ['admin', 'manager', 'cashier', 'waiter'];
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
  // HELP2: null, or { busy }, { none }, { ask, options }; chosen: the answer on the screen was picked by the AI.
  const [titles, setTitles] = useState(0);
  const [pick, setPick] = useState(null);
  const [chosen, setChosen] = useState(false);
  // HELP3: a question about a real order, bill or price ("is bill 120 paid?") that is looked up on the server.
  const [look, setLook] = useState(null);
  // HELP4: null, or { ask } (a change that was typed), { undo } (a line of the log) or { list: true }. HELP5: { feedback }.
  const [change, setChange] = useState(null);
  const thinking = useRef(null);
  const moved = useRef(false);
  // HELP5: the marked command (-1: none, the answers have the arrows), and whether Esc closed the list of commands.
  const [mine, setMine] = useState(-1);
  const [shut, setShut] = useState(false);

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
    aiTitles().then((most) => { if (alive) setTitles(most); });
    input.current?.focus();
    return () => {
      alive = false;
      thinking.current?.abort();
    };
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
  const command = useMemo(() => readCommand(text, who), [text, who]);
  const offers = useMemo(() => (shut || answer || look || change ? [] : commandsFor(text, who)), [shut, answer, look, change, text, who]);
  const marked = Math.min(command ? Math.max(mine, 0) : mine, offers.length - 1);
  const found = useMemo(() => {
    // Behind "problem:" the ready answers stay below the card: one of them may already help.
    const about = command ? (command.command?.id === 'problem' && command.rest) || null : text;
    if (!help || about === null) return [];
    return asked ? search(help.index, about, { may, bonus: pageBonus(pathname), limit: 6 }) : questionsFor(help, pathname, may);
  }, [help, text, asked, command, may, pathname]);
  // The look-up is one line of the list: on top when nothing else can be meant, otherwise below the answers.
  const looked = useMemo(() => {
    const ask = help && asked && !command ? readLook(text) : null;
    if (!ask || !mayLook(ask, who)) return null;
    const answered = isKnown(help.index, text);
    if (answered && ask.kind === 'item') return null;
    return { id: 'look', look: ask, first: ask.over || (ask.first && !answered) };
  }, [help, asked, command, text, who]);
  // "Cancel order 45": on top when it says everything, otherwise below the answers. Opening it only shows the card.
  const changed = useMemo(() => {
    if (!help || !asked || command) return null;
    if (asksForList(text)) return who.roles.some((r) => CHANGERS.includes(r)) ? { id: 'change', change: { list: true }, first: true } : null;
    const typed = readChange(text);
    const ask = typed && mayChange(typed, who);
    // A sentence that a ready answer knows, without a number in it, is a question about the software.
    if (!ask || (ask.value === undefined && !ask.missing && !ask.kind.includes('-') && isKnown(help.index, text))) return null;
    return { id: 'change', change: { ask }, first: ask.first };
  }, [help, asked, command, text, who]);
  // "Cancel order: 45", picked from the list or typed with "/": the same line as for the sentence.
  const said = useMemo(() => (command?.command ? askOf(command, who) : null), [command, who]);
  // "I found a problem": offered on top, unless it is a wish or a question that Help knows. "Printer problem hai" may be a question
  // too, so there it stands below the answers.
  const told = useMemo(() => {
    const feedback = help && asked && !command && !changed && !looked && maySend(who) && !isKnown(help.index, text) ? readFeedback(text) : null;
    return feedback ? { change: { feedback }, first: !feedback.low } : null;
  }, [help, asked, command, changed, looked, text, who]);
  const list = useMemo(() => {
    const say = said ?? told;
    const [wish, seek] = say ? [say.change && { first: true, ...say, id: 'change' }, say.look && { id: 'look', ...say, first: true }] : [changed, looked];
    const lines = [wish && { ...wish, q: { en: wish.change.feedback ? t('helpFeedback.line', { kind: t(`helpFeedback.kind.${wish.change.feedback.kind}`) }) : wish.change.list ? t('helpChange.list') : changeText(wish.change.ask, t) } }, seek && { ...seek, q: { en: askText(seek.look, t) } }].filter(Boolean);
    const answers = asked ? found.slice(0, 5 - lines.length) : found;
    // What is wanted stands above what is asked.
    const top = lines.filter((l, n) => l.first && (n === 0 || !wish?.first));
    return [...top, ...answers, ...lines.filter((l) => !top.includes(l))];
  }, [asked, found, looked, changed, said, told, t]);
  // A question that found nothing is kept once, when the person stops typing it for a moment and later closes Help or asks us.
  const none = help && asked && !answer && !command && offers.length === 0 && list.length === 0 ? text : null;
  const unanswered = useRef(null);
  useEffect(() => {
    if (none === null) return undefined;
    const wait = setTimeout(() => { unanswered.current = { text: none, language: lang, page: pathname }; }, 1500);
    return () => clearTimeout(wait);
  }, [none, lang, pathname]);
  useEffect(() => () => { if (unanswered.current) keepQuestion(unanswered.current); }, []);
  const active = marked >= 0 ? -1 : Math.min(mark, list.length - 1);

  const quiet = () => {
    thinking.current?.abort();
    thinking.current = null;
    setPick(null);
  };
  const read = (a, byAi = false) => {
    if (!a) return;
    quiet();
    if (a.look || a.change) {
      setLook(a.look ?? null);
      setChange(a.change ?? null);
      return;
    }
    setChosen(byAi);
    setAnswer(a);
    setVerdict(null);
    setTimeout(() => title.current?.focus(), 0);
  };
  // One question to the AI at a time; typing on, or opening an answer, forgets it.
  const think = async () => {
    const mine = new AbortController();
    quiet();
    thinking.current = mine;
    setPick({ busy: true });
    const said = await askAi(help, text, { may, bonus: pageBonus(pathname), titles, who, signal: mine.signal });
    if (thinking.current !== mine) return;
    thinking.current = null;
    // Without help from the AI the list stays, and Enter opens its first question.
    moved.current = true;
    if (said?.answer) read(said.answer, true);
    else if (said?.look) setLook(said.look);
    else setPick(said);
    if (said?.none) unanswered.current = { text, language: lang, page: pathname };
  };
  const canThink = titles > 0 && help && asked && !command && !answer && !looked?.first && !changed?.first && wordsOf(text).length > 1 && !isKnown(help.index, text);
  const toList = () => {
    setAnswer(null);
    setLook(null);
    setChange(null);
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
    if (e.nativeEvent.isComposing || e.defaultPrevented) return;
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
  const write = (value) => {
    setText(value);
    setMark(0);
    setMine(-1);
    if (value.trim() === '' || value.trimStart().startsWith('/')) setShut(false);
    setAnswer(null);
    setLook(null);
    setChange(null);
    quiet();
    moved.current = false;
  };
  const pickCommand = (one) => {
    write(startOf(one, lang));
    input.current?.focus();
    if (!needsMore(one)) read(askOf({ command: one, rest: '' }, who));
  };
  // The commands stand above the box and the answers below it: Up from the first answer goes to the commands, and Down comes back.
  const onCommandKey = (e) => {
    const [up, down] = [e.key === 'ArrowUp', e.key === 'ArrowDown'];
    if (up || down) {
      const all = offers.length + (command ? 0 : list.length);
      const at = marked >= 0 ? marked : offers.length + active;
      const next = (at + (down ? 1 : all - 1)) % all;
      moved.current = true;
      setMine(next < offers.length ? next : -1);
      setMark(Math.max(next - offers.length, 0));
    } else if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && (marked >= 0 || list.length === 0))) pickCommand(offers[Math.max(marked, 0)]);
    else if (e.key === 'Escape') {
      if (command) write('');
      else setShut(true);
      setMine(-1);
    } else return false;
    e.preventDefault();
    return true;
  };
  const onBoxKey = (e) => {
    if (e.nativeEvent.isComposing || (offers.length > 0 && onCommandKey(e))) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      moved.current = true;
      setMark(list.length ? (active + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length : 0);
    } else if (e.key === 'Enter' && canThink && !moved.current) think();
    else if (e.key === 'Enter') {
      if (none !== null) unanswered.current = { text: none, language: lang, page: pathname };
      read(list[active]);
    } else return;
    e.preventDefault();
  };

  const others = (asked ? found : questionsFor(help ?? { pageQuestions: { '*': [] }, byId: new Map() }, pathname, may)).filter((a) => a.id !== answer?.id).slice(0, 3);
  const here = pageWay(pathname, t).at(-1);
  const page = answer && pageOf(answer, who);
  // A question without an answer can go to us as it is.
  const sendIt = maySend(who) ? () => setChange({ feedback: { kind: 'other', text: text.trim() } }) : undefined;
  const listed = help && !answer && !look && !change;
  const hint = command?.command && !answer && !look && !change ? hintOf(command.command, lang) : null;
  const goTo = (to) => {
    navigate(to);
    onClose();
  };
  return (
    <div className="help-back" role="presentation" onClick={() => onClose()}>
      <div ref={box} className="help-panel" role="dialog" aria-modal="true" aria-labelledby="help-box-title" onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <DialogHeader id="help-box-title" title={t('helpBox.title')} onClose={() => onClose()} />
        {offers.length > 0 && <CommandList list={offers} active={marked} onMark={setMine} onPick={pickCommand} />}
        <div className="help-ask-box">
          <input ref={input} id="help-question" className="form-control" role="combobox" aria-expanded={offers.length > 0 || (!answer && !look && !change && list.length > 0)} aria-controls={marked >= 0 ? 'help-commands' : 'help-list'}
            aria-autocomplete="list" aria-label={t('helpBox.ask')} aria-describedby={hint ? 'help-hint' : undefined}
            aria-activedescendant={marked >= 0 ? `help-c-${marked}` : !answer && !look && !change && active >= 0 ? `help-q-${active}` : undefined} placeholder={t('helpBox.ask')} autoComplete="off" maxLength={command?.command?.does.startsWith('feedback') ? LONGEST : 200} value={text}
            onChange={(e) => write(e.target.value)} onKeyDown={onBoxKey} />
          {hint && command.rest === '' && <span className="form-control help-hint" aria-hidden="true"><span>{text}</span><span>{hint}</span></span>}
        </div>
        {hint && <p id="help-hint" className={command.rest !== '' && !said ? 'pos-hint mb-0' : 'help-hint-line'}>{t('helpCommand.next', { hint })}</p>}
        {command?.query !== undefined && offers.length === 0 && !shut && listed && <p className="pos-hint mb-0" role="status">{t('helpCommand.nothing')}</p>}
        {failed && (
          <div role="alert">
            <p className="mb-2">{t('helpBox.notLoaded')}</p>
            <button type="button" className="btn btn-outline-secondary" onClick={load}>{t('common.retry')}</button>
          </div>
        )}
        {!help && !failed && <p className="pos-hint mb-0" role="status">{t('common.loading')}</p>}
        {canThink && !pick && !look && !change && <button type="button" className="btn btn-primary" onClick={think}>{t('helpAi.find')}</button>}
        {pick && !answer && !look && !change && <AiSays pick={pick} may={may} help={help} onOpen={read} onSend={sendIt} question={text} page={here} near={list.length > 0} />}
        {listed && list.length > 0 && !pick?.ask && (
          <>
            {!pick?.none && <p className="help-label">{t(asked ? 'helpBox.found' : 'helpBox.often')}</p>}
            <Questions list={list} active={active} onMark={setMark} onOpen={read} label={t(asked ? 'helpBox.found' : 'helpBox.often')} />
          </>
        )}
        {listed && asked && !command && offers.length === 0 && list.length === 0 && !pick && (
          <div role="status">
            <p className="fw-semibold mb-1">{t('helpBox.none')}</p>
            <p className="pos-hint">{t('helpBox.noneHint')}</p>
            <Often list={questionsFor(help, pathname, may, 4)} onOpen={read} />
            <Support question={text} page={here} onSend={sendIt} />
          </div>
        )}
        {look && <LookCard key={JSON.stringify(look)} ask={look} who={who} onBack={toList} onOpenPage={goTo} />}
        {change?.list && <ChangeList onBack={toList} onUndo={(undo) => setChange({ undo })} />}
        {change?.feedback && <FeedbackCard key={change.feedback.text} start={change.feedback} page={pathname} onBack={toList} onDone={() => { write(''); toList(); }} />}
        {change && !change.list && !change.feedback && (
          <ChangeCard key={change.undo ? `undo-${change.undo.id}` : JSON.stringify(change.ask)} ask={change.ask} undo={change.undo} typed={asked ? text : undefined} who={who} onBack={toList} onList={() => setChange({ list: true })}
            onUndo={(undo) => setChange({ undo })} onOpenPage={goTo} />
        )}
        {listed && !asked && commandsFor('/', who).length > 0 && <button type="button" className="btn btn-link help-return" onClick={() => { write('/'); input.current?.focus(); }}>{t('helpCommand.all')}</button>}
        {listed && !asked && who.roles.some((r) => CHANGERS.includes(r)) && <button type="button" className="btn btn-link help-return" onClick={() => setChange({ list: true })}>{t('helpChange.list')}</button>}
        {answer && !look && (
          <article className="help-answer" aria-labelledby="help-answer-title">
            <button type="button" className="btn btn-link help-return" onClick={toList}><Icon name="chevron-left" />{t('helpBox.back')}</button>
            <h3 id="help-answer-title" ref={title} tabIndex={-1}>{inLanguage(answer.q, lang)}</h3>
            <Steps answer={answer} />
            {chosen && <p className="pos-hint mb-0">{t('helpAi.chosen')}</p>}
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
