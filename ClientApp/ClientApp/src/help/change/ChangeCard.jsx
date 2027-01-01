import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import { autoPrintAllowed } from '../../print/autoPrint';
import { printDocument } from '../../print/directPrint';
import Icon from '../../ui/Icon';
import { useToast } from '../../ui/ToastContext';
import { pageOf } from '../helpRules';
import { pageWay } from '../helpSteps';
import { Which } from '../look/LookCard';
import { thingDetails, thingTitle } from '../look/lookData';
import { cardOf, changeText, lineText, madeText, refusalText, sayYes, undoCardOf, undoYes } from './changeData';

const ofOrder = (kind) => kind.startsWith('order-');
// The reasons to pick, and how long an own one may be. For cash in and out it is always typed: what the money was for.
const REASONS = {
  order: { keys: ['orders.reasonCustomerLeft', 'orders.reasonWrongOrder', 'orders.reasonOutOfStock'], most: 200 },
  money: { keys: ['helpChange.why.typedWrong', 'helpChange.why.twice'], most: 60 },
  cash: { keys: [], most: 100 },
};
const reasonsOf = (kind) => REASONS[ofOrder(kind) ? 'order' : kind.startsWith('cash-') ? 'cash' : 'money'];
const wayBackOf = (kind) => ofOrder(kind) ? 'order' : { 'pay-method': 'pay', expense: 'expense', 'cash-in': 'cash', 'cash-out': 'cash' }[kind] ?? 'other';
const NONE = { price: 'item', soldout: 'item', available: 'item', remove: 'item', stock: 'item', 'held-remove': 'held' };
// Nothing found, for the corrections of money.
const NO_MONEY = ['expense', 'expense-remove', 'khata-takeback', 'purchase-cancel', 'cash-in', 'cash-out'];

export function Lines({ lines }) {
  const { t } = useI18n();
  return (
    <dl className="help-change-lines">
      {lines.map((line) => {
        const { label, before, after } = lineText(line, t);
        return (
          <div key={`${line.key}-${line.name ?? ''}`}>
            <dt>{label}</dt>
            <dd><span>{before}</span> <span aria-hidden="true">→</span><span className="visually-hidden">{t('helpChange.becomes')}</span> <strong>{after}</strong></dd>
          </div>
        );
      })}
    </dl>
  );
}

// "Change the price of paneer": to what? The box asks and does not guess.
function Ask({ ask, onSay }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const table = ask.missing === 'to';
  const value = table ? text.trim() : Number(text.replaceAll(',', ''));
  const ok = text.trim() !== '' && (table || Number.isFinite(value));
  const go = (e) => {
    e.preventDefault();
    if (ok) onSay({ ...ask, [ask.missing]: value, missing: undefined });
  };
  return (
    <form className="help-number" onSubmit={go}>
      <label htmlFor="help-change-value">{t(`helpChange.ask.${ask.kind}`)}</label>
      <input id="help-change-value" className="form-control" inputMode={table ? undefined : 'decimal'} autoComplete="off" maxLength={10} value={text} ref={(input) => { if (input && !text) input.focus(); }}
        onChange={(e) => setText(table ? e.target.value : e.target.value.replace(/[^\d.,]/g, ''))} />
      <button type="submit" className="btn btn-outline-secondary" disabled={!ok}>{t('helpChange.show')}</button>
    </form>
  );
}

function Choice({ name, options, value, onPick }) {
  return options.map((o) => (
    <label key={o.id} className="help-choice">
      <input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onPick(o.id)} />
      <span>{o.name}</span>
    </label>
  ));
}

// HELP4: what would be changed, now -> after, from the real data. Only "Yes, do it" changes something. "No" has the focus, so Enter
// alone never does it; the server looks again on Yes, and shows the card new when something changed in the meantime.
export default function ChangeCard({ ask: first, undo, typed, who, onBack, onList, onUndo, onOpenPage }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const { showToast } = useToast();
  const title = useRef(null);
  const no = useRef(null);
  const [ask, setAsk] = useState(first ?? null);
  const [reply, setReply] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState(first?.reason ? { id: 'own', text: first.reason } : { id: first?.kind.startsWith('cash-') ? 'own' : null, text: '' });
  const [table, setTable] = useState(null);
  const [pin, setPin] = useState('');
  const [problem, setProblem] = useState(null);
  const said = reply?.to === (undo ?? ask) ? reply.card : null;
  const kind = undo?.kind ?? ask.kind;

  useEffect(() => {
    if (ask?.missing) return undefined;
    const stop = new AbortController();
    title.current?.focus();
    const work = undo ? undoCardOf(undo, stop.signal) : cardOf(ask, stop.signal);
    work.then((card) => { if (!stop.signal.aborted) setReply({ to: undo ?? ask, card }); });
    return () => stop.abort();
  }, [ask, undo]);

  const open = said?.state === 'card' || said?.state === 'changed';
  useEffect(() => {
    if (open) no.current?.focus();
    else if (said) title.current?.focus();
  }, [open, said]);

  const kot = autoPrintAllowed('kot', user?.roles);
  const reasons = reasonsOf(kind);
  const why = reason.id === 'own' ? reason.text.trim() : reason.id && t(reason.id);
  const ready = open && !busy && (!said.needs.includes('reason') || Boolean(why)) && (!said.needs.includes('table') || said.options.some((o) => o.id === table)) && (!said.needsPin || pin.length >= 4);
  const yes = async () => {
    setBusy(true);
    setProblem(null);
    const extra = { reason: why || undefined, to: table ?? undefined, pin: pin || undefined, typed };
    const card = undo ? await undoYes(undo, said, extra) : await sayYes(ask, said, extra);
    setBusy(false);
    setPin('');
    if (card.state === 'pin') {
      setProblem(t({ 'pin-required': 'approval.pinRequired', 'wrong-pin': 'helpChange.pinWrong' }[card.code] ?? 'helpChange.pinMany'));
      return;
    }
    if (card.state === 'failed') {
      setProblem(card.message || t('helpChange.failed'));
      return;
    }
    setReply({ to: undo ?? ask, card });
    // The dishes of an order that was taken back go to the kitchen again; without a kitchen screen as a printed ticket.
    if (card.state === 'done' && undo && kind === 'order-cancel' && kot) void Promise.resolve(printDocument({ kind: 'kot', id: undo.thingId, showToast, t })).catch(() => {});
  };

  const thing = said?.thing;
  const lines = said?.lines ?? [];
  const also = [...(said?.also ?? []), ...(open && kot && !undo && (kind === 'order-cancel' || kind === 'order-quantity') ? ['kitchenTell'] : [])];
  const askTitle = undo ? t('helpChange.undoOf', { what: madeText(undo, t) }) : changeText(ask, t);
  const page = said?.state === 'refused' && said.refusal.page && pageOf({ to: said.refusal.page }, who);
  const which = said?.state === 'which' && (thing ? { kind: 'line' } : { kind: ofOrder(kind) ? 'order' : kind === 'pay-method' ? 'bill' : kind, number: ask.number });
  const none = NO_MONEY.includes(kind) ? `helpChange.none.${kind.startsWith('cash-') ? 'drawer' : kind.replace('-remove', '')}` : `helpLook.none.${NONE[kind] ?? (kind === 'pay-method' ? 'bill' : ask?.table ? 'table' : ask?.number || undo ? 'order' : 'today')}`;
  const pick = (one) => setAsk(one.kind === 'line' ? { ...ask, id: thing.id, thingKind: thing.kind, line: one.id } : { ...ask, id: one.id, thingKind: one.kind });
  const button = (key, onClick, text) => <button key={key} type="button" className="btn btn-outline-secondary" onClick={onClick}>{text}</button>;
  return (
    <article className="help-answer" aria-labelledby="help-change-title" aria-busy={busy || (!said && !ask?.missing)}>
      <button type="button" className="btn btn-link help-return" onClick={onBack}><Icon name="chevron-left" />{t('helpBox.back')}</button>
      <h3 id="help-change-title" ref={title} tabIndex={-1}>{askTitle}</h3>
      {ask?.missing && <Ask ask={ask} onSay={setAsk} />}
      <div className="help-look" role="status">
        {!said && !ask?.missing && <p className="pos-hint mb-0">{t('helpLook.busy')}</p>}
        {said?.state === 'done' && <p className="fw-semibold mb-1">{t(undo ? 'helpChange.undone' : 'helpChange.done')}</p>}
        {said?.state === 'changed' && <p className="fw-semibold mb-1">{t('helpChange.changed')}</p>}
        {said?.state === 'missing' && <p className="mb-0">{t(none)} {said.last && ask?.number && t('helpLook.last', { number: said.last })}</p>}
        {said?.state === 'refused' && <><p className="fw-semibold mb-1">{thingTitle(thing, t)}</p><p className="mb-0">{refusalText(said.refusal, t)}</p></>}
        {said?.state === 'notYours' && <p className="mb-0">{t('helpChange.notYours')}</p>}
        {said?.state === 'failed' && <p className="mb-0">{said.message || t('helpChange.cardFailed')}</p>}
      </div>
      {which && <Which ask={which} said={said} onPick={pick} onNumber={(number) => setAsk({ ...ask, number, table: undefined, id: undefined, thingKind: undefined, line: undefined })} />}
      {(open || said?.state === 'done') && (
        <div className="help-change">
          <p className="mb-2"><strong>{thingTitle(thing, t)}</strong> <span className="pos-hint">{thingDetails({ ...thing, total: null }, t)}</span></p>
          <Lines lines={lines} />
          {open && also.length > 0 && <><h4>{t('helpChange.also.title')}</h4><ul>{also.map((key) => <li key={key}>{t(`helpChange.also.${key}`)}</li>)}</ul></>}
          {open && <p className="pos-hint mb-0">{t(undo ? 'helpChange.canUndo.undo' : said.wayBack === false ? `helpChange.noWay.${kind}` : `helpChange.canUndo.${wayBackOf(kind)}`)}</p>}
          {said.state === 'done' && ['dish', 'product'].includes(thing.kind) && <p className="pos-hint mb-0">{t('helpChange.also.refresh')}</p>}
        </div>
      )}
      {open && (
        <>
          {said.needs.includes('reason') && (
            <fieldset className="help-choices">
              <legend className="fs-6 fw-semibold">{t(kind === 'order-cancel' ? 'helpChange.reason' : kind.startsWith('cash-') ? 'helpChange.why.cash' : 'helpChange.why.money')}</legend>
              {reasons.keys.length > 0 && <Choice name="help-reason" value={reason.id} onPick={(id) => setReason({ ...reason, id })} options={[...reasons.keys.map((id) => ({ id, name: t(id) })), { id: 'own', name: t('orders.reasonOther') }]} />}
              {reason.id === 'own' && <input className="form-control" aria-label={t('helpChange.reasonType')} placeholder={t('helpChange.reasonType')} maxLength={reasons.most} value={reason.text} onChange={(e) => setReason({ id: 'own', text: e.target.value })} />}
            </fieldset>
          )}
          {said.needs.includes('table') && (
            <fieldset className="help-choices">
              <legend className="fs-6 fw-semibold">{t('helpChange.tableAsk')}</legend>
              <Choice name="help-table" value={table} onPick={setTable} options={said.options} />
            </fieldset>
          )}
          {said.needsPin && (
            <div className="help-number">
              <label htmlFor="help-pin">{t('approval.pin')}</label>
              <input id="help-pin" type="password" className="form-control" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
            </div>
          )}
          {problem && <p className="text-danger mb-0" role="alert">{problem}</p>}
          <p className="fw-semibold mb-0">{t('helpChange.nothingYet')}</p>
          <div className="help-support">
            <button type="button" className="btn btn-primary" disabled={!ready} onClick={yes}>{t(busy ? 'helpChange.busy' : 'helpChange.yes')}</button>
            <button type="button" className="btn btn-outline-secondary" ref={no} disabled={busy} onClick={onBack}>{t('helpChange.no')}</button>
          </div>
          {kind === 'order-quantity' && !undo && <button type="button" className="btn btn-link help-return" onClick={() => onOpenPage(`/pos?edit=${thing.id}`)}>{t('helpChange.openOrder')}</button>}
        </>
      )}
      {said?.state === 'failed' && button('retry', () => (undo ? onUndo({ ...undo }) : setAsk({ ...ask })), t('common.retry'))}
      <div className="help-support">
        {said?.state === 'done' && said.change?.mayUndo && button('undo', () => onUndo(said.change), t('helpChange.undo'))}
        {page && button('page', () => onOpenPage(page), t('helpBox.openPage', { page: pageWay(page, t).at(-1) }))}
        {(said?.state === 'done' || problem) && button('list', onList, t('helpChange.list'))}
      </div>
    </article>
  );
}
