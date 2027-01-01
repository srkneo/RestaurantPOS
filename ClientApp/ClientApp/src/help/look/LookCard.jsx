import React, { useEffect, useRef, useState } from 'react';
import { useCapabilities } from '../../CapabilityContext';
import { useI18n } from '../../i18n/I18nContext';
import Icon from '../../ui/Icon';
import { pageOf } from '../helpRules';
import { pageWay } from '../helpSteps';
import { askText, factText, lookUp, lookUpOne, pagesOf, thingDetails, thingTitle } from './lookData';

function Facts({ facts, strong }) {
  const { t } = useI18n();
  const { has } = useCapabilities();
  return (
    <ul className="help-facts">
      {facts.map((f, n) => <li key={`${f.key}-${n}`} className={strong && n === 0 ? 'fw-semibold' : undefined}>{factText(f, t, has('kitchen-screen'))}</li>)}
    </ul>
  );
}

const WITH_NUMBER = ['order', 'bill'];

// More than one fits, or no number was typed: the person picks, we never guess.
export function Which({ ask, said, onPick, onNumber }) {
  const { t } = useI18n();
  const [number, setNumber] = useState('');
  const go = (e) => {
    e.preventDefault();
    if (Number(number) > 0) onNumber(String(Number(number)));
  };
  return (
    <>
      <fieldset className="help-ask">
        <legend className="fs-6 fw-semibold">{t(said.state === 'which' ? (ask.number ? 'helpLook.whichNumber' : 'helpLook.which') : `helpLook.ask.${ask.kind}`)}</legend>
        {said.things.map((thing) => {
          const text = <><span>{thingTitle(thing, t)}</span><small>{thingDetails(thing, t)}</small></>;
          return thing.kind.startsWith('removed') ? <div key={`${thing.kind}-${thing.id}`} className="help-thing">{text}</div>
            : <button key={`${thing.kind}-${thing.id}`} type="button" className="btn btn-outline-secondary help-thing" onClick={() => onPick(thing)}>{text}</button>;
        })}
      </fieldset>
      {WITH_NUMBER.includes(ask.kind) && (
        <form className="help-number" onSubmit={go}>
          <label htmlFor="help-look-number">{t('helpLook.number')}</label>
          <input id="help-look-number" className="form-control" inputMode="numeric" autoComplete="off" maxLength={6} value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} />
          <button type="submit" className="btn btn-outline-secondary">{t('helpLook.go')}</button>
        </form>
      )}
      {said.more && <p className="pos-hint mb-0">{t('helpLook.more')}</p>}
    </>
  );
}

const noneKey = (ask) => (ask.phone ? 'phone' : ['order', 'bill'].includes(ask.kind) && !ask.number && !ask.table ? 'today' : ask.kind);

// HELP3: the answer from the shop's own orders, bills and prices. It only shows; nothing here changes anything.
export default function LookCard({ ask: first, who, onBack, onOpenPage, children }) {
  const { t } = useI18n();
  const title = useRef(null);
  const [asked, setAsked] = useState({ ask: first });
  const [reply, setReply] = useState(null);
  const { ask, thing: chosen } = asked;
  // An answer to an earlier question is not shown under the new one.
  const said = reply?.to === asked ? reply.said : null;
  useEffect(() => {
    const stop = new AbortController();
    title.current?.focus();
    const work = asked.thing ? lookUpOne(asked.thing, asked.ask.topic, stop.signal) : lookUp(asked.ask, stop.signal);
    work.then((answer) => { if (!stop.signal.aborted) setReply({ to: asked, said: answer }); });
    return () => stop.abort();
  }, [asked]);

  const found = said?.state === 'found';
  const pages = pagesOf(found ? said.thing.kind : ask.kind);
  const page = pages && pageOf({ to: pages }, who);
  const things = said?.things?.length > 0;
  return (
    <article className="help-answer" aria-labelledby="help-look-title" aria-busy={!said}>
      <button type="button" className="btn btn-link help-return" onClick={onBack}><Icon name="chevron-left" />{t('helpBox.back')}</button>
      <h3 id="help-look-title" ref={title} tabIndex={-1}>{found ? thingTitle(said.thing, t) : askText(ask, t)}</h3>
      <div className="help-look" role="status">
        {!said && <p className="pos-hint mb-0">{t('helpLook.busy')}</p>}
        {found && (
          <>
            {thingDetails({ ...said.thing, total: null, at: null }, t) && <p className="pos-hint mb-1">{thingDetails({ ...said.thing, total: null, at: null }, t)}</p>}
            <Facts facts={said.facts} strong />
            {said.also && <><h4>{thingTitle(said.also, t)}</h4><Facts facts={said.alsoFacts} /></>}
          </>
        )}
        {(said?.state === 'missing' || (said?.state === 'list' && !things)) && (
          <p className="mb-0">{t(`helpLook.none.${noneKey(ask)}`)} {said.last && ask.number && t('helpLook.last', { number: said.last })}</p>
        )}
        {(said?.state === 'notYours' || said?.state === 'failed') && <p className="mb-0">{t(`helpLook.${said.state}`)}</p>}
      </div>
      {things && <Which ask={ask} said={said} onPick={(thing) => setAsked({ ask, thing })} onNumber={(number) => setAsked({ ask: { ...ask, number, table: undefined } })} />}
      {said?.state === 'failed' && <button type="button" className="btn btn-outline-secondary" onClick={() => setAsked({ ask: { ...ask }, thing: chosen })}>{t('common.retry')}</button>}
      {found && children?.(said)}
      {page && said && said.state !== 'failed' && <button type="button" className="btn btn-outline-secondary" onClick={() => onOpenPage(page)}>{t('helpBox.openPage', { page: pageWay(page, t).at(-1) })}</button>}
    </article>
  );
}
