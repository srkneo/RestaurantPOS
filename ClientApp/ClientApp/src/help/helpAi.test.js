import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LANGUAGES } from '../i18n/I18nContext';
import { ASKS } from './helpAsks';
import { aiTitles, askAi, choicesFor } from './helpAi';
import { loadHelp } from './helpData';
import { maySee } from './helpRules';
import { isKnown } from './helpSearch';
import { grammarOf, promptOf } from '../../../../windows/tools/help-ai-test/prompt.mjs';

const RESTAURANT = { roles: ['admin'], keys: ['tables', 'kitchen-screen', 'stock', 'loyalty', 'tokens'], pc: false, path: '/orders' };
const GROCERY = { roles: ['admin'], keys: ['retail', 'capture'], pc: false, path: '/retail/pos' };
const personOf = (who) => { const full = { ...who, has: (k) => who.keys.includes(k) }; return (a) => maySee(a, full); };
let help;
beforeAll(async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
  help = await loadHelp();
});
afterEach(() => { vi.unstubAllGlobals(); });
const answers = (body, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })));
const sent = () => JSON.parse(fetch.mock.calls[0][1].body);

describe('HELP2 questions back', () => {
  it('have a name of their own, three languages and at least two answers that exist', () => {
    expect(new Set(ASKS.map((a) => a.id)).size).toBe(ASKS.length);
    const texts = (t) => LANGUAGES.map((l) => t[l.code]);
    const wrong = ASKS.flatMap((a) => [
      !/^ask-[a-z-]+$/.test(a.id) && a.id,
      ...texts(a.q).map((x) => !x?.endsWith('?') && `${a.id}: ${x}`),
      a.options.length < 2 && a.id,
      new Set(a.options.map((o) => o.id)).size !== a.options.length && a.id,
      ...a.options.flatMap((o) => [!help.byId.has(o.id) && o.id, ...texts(o.label).map((x) => (!x || x.length > 50) && `${o.id}: ${x}`)]),
    ]).filter(Boolean);
    expect(wrong).toEqual([]);
    expect(ASKS.some((a) => help.byId.has(a.id))).toBe(false);
  });
});

describe('HELP2 what the AI may choose from', () => {
  it('is at most 20 answers and 4 questions back, only of this person, with English titles', () => {
    const may = personOf(RESTAURANT);
    const choices = choicesFor(help, 'kitchen printer nathi chaltu bill pan nathi avtu', { may, titles: 20 });
    expect(choices.length).toBeLessThanOrEqual(24);
    expect(choices.map((c) => c.id)).toEqual(expect.arrayContaining(['print-bill-not', 'kot-not-printing', 'ask-print']));
    expect(choices.filter((c) => c.id.startsWith('ask-')).length).toBeLessThanOrEqual(4);
    choices.forEach((c) => expect(c.title).toBe((help.byId.get(c.id) ?? ASKS.find((a) => a.id === c.id)).q.en));
    expect(choices.some((c) => /^g[a-z]?-|^gsh/.test(c.id))).toBe(false);
    const cashier = choicesFor(help, 'add new cashier password', { may: personOf({ ...RESTAURANT, roles: ['waiter'] }), titles: 20 }).map((c) => c.id);
    expect(cashier).not.toContain('add-staff');
  });

  it('asks a grocery shop only about the grocery counter', () => {
    const choices = choicesFor(help, 'cancel item bill wrong', { may: personOf(GROCERY), titles: 20 }).map((c) => c.id);
    expect(choices).toContain('ask-cancel');
    expect(choices).not.toContain('cancel-order');
  });

  it('knows when nobody has to think: the exact words of a question', () => {
    expect(isKnown(help.index, 'How do I add a cashier or waiter?')).toBe(true);
    expect(isKnown(help.index, 'mane navo manas rakhvo chhe kaam par')).toBe(false);
  });
});

describe('HELP2 asking', () => {
  const may = personOf(RESTAURANT);
  const text = 'call 9876543210: kitchen printer nathi chaltu';

  it('sends the question without long numbers, and opens the answer that was chosen', async () => {
    answers({ state: 'found', id: 'kot-not-printing' });
    expect((await askAi(help, text, { may, titles: 20 })).answer.id).toBe('kot-not-printing');
    expect(Object.keys(sent())).toEqual(['text', 'choices']);
    expect(sent().text).toBe('call : kitchen printer nathi chaltu');
  });

  it('shows our question back with the options of this person', async () => {
    answers({ state: 'found', id: 'ask-print' });
    const said = await askAi(help, 'kitchen printer bill nathi chaltu', { may, titles: 20 });
    expect(said.ask.id).toBe('ask-print');
    expect(said.options.map((o) => o.id)).toEqual(['print-bill-not', 'kot-not-printing']);
  });

  it('knows none, and never uses anything that was not in the list', async () => {
    answers({ state: 'none' });
    expect(await askAi(help, text, { may, titles: 20 })).toEqual({ none: true });
    for (const id of ['g-scan', 'delete-everything', null]) {
      answers({ state: 'found', id });
      expect(await askAi(help, text, { may, titles: 20 })).toBeNull();
    }
  });

  it('says nothing when it is off, slow or broken', async () => {
    answers({ state: 'off' });
    expect(await askAi(help, text, { may, titles: 20 })).toBeNull();
    answers({}, false);
    expect(await askAi(help, text, { may, titles: 20 })).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no internet'); }));
    expect(await askAi(help, text, { may, titles: 20 })).toBeNull();
    expect(await aiTitles()).toBe(0);
    answers({ on: false, titles: 20 });
    expect(await aiTitles()).toBe(0);
    answers({ on: true, titles: 20 });
    expect(await aiTitles()).toBe(20);
  });

  it('does not ask when no word is known', async () => {
    answers({ state: 'found', id: 'add-staff' });
    expect(await askAi(help, 'xqzt vvkk', { may, titles: 20 })).toEqual({ none: true });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('HELP2 measuring program', () => {
  it('sends the same text as the server', () => {
    const sample = JSON.parse(readFileSync(join(process.cwd(), '..', '..', 'windows', 'tools', 'help-ai-test', 'help-ai-sample.json'), 'utf8'));
    expect(promptOf(sample.text, sample.choices)).toBe(sample.prompt);
    expect(grammarOf(sample.choices)).toBe(sample.grammar);
  });

  it('has questions with an answer that exists, and that nobody added to the answers', () => {
    const { questions, nothing } = JSON.parse(readFileSync(join(process.cwd(), '..', '..', 'windows', 'tools', 'help-ai-test', 'questions.json'), 'utf8'));
    expect(questions.length).toBeGreaterThanOrEqual(150);
    expect(nothing.length).toBeGreaterThanOrEqual(40);
    expect(questions.flatMap((q) => q.answers).filter((id) => !help.byId.has(id) && !ASKS.some((a) => a.id === id))).toEqual([]);
    // A question that the search knows word for word measures nothing.
    expect(questions.filter((q) => isKnown(help.index, q.text)).map((q) => q.text)).toEqual([]);
  });
});
