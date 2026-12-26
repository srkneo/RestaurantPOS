import { describe, expect, it } from 'vitest';
import * as ALL from './answers';
import { knownTexts, pageBonus, questionsFor } from './helpData';
import { buildIndex, oneLetterOff, search, soundOf, wordsOf } from './helpSearch';
import { SAME_WORDS } from './helpWords';
import { maySee } from './helpRules';

// HELP1: what people really type (English, Gujarati, Hindi, also in English letters and with typing mistakes) and the answer
// that has to come first. The questions are in typed/*.json: { "answer id": ["typed", ...] }.
const TYPED = Object.values(import.meta.glob('./typed/*.json', { eager: true, import: 'default' })).flatMap((file) => Object.entries(file));
const FOOD = 'tables kitchen-screen tokens reservations qr-ordering feedback loyalty stock recipes combos sell-by-weight simple-counter shifts credit-notes tips expenses offers due advance-orders'.split(' ');
const who = (role, keys, { pc = false, path = '/' } = {}) => ({ roles: [role], keys, has: (k) => !k || keys === null || keys.includes(k), pc, path });
const OWNERS = [who('admin', FOOD), who('admin', ['retail', 'shifts', 'expenses', 'credit-notes']), who('admin', FOOD, { pc: true }), who('admin', [...FOOD, 'retail'])];
const index = buildIndex(ALL.ANSWERS, knownTexts(ALL));
const byId = new Map(ALL.ANSWERS.map((a) => [a.id, a]));
const ask = (text, person = OWNERS[0]) => search(index, text, { may: (a) => maySee(a, person) }).map((a) => a.id);

describe('HELP1 search', () => {
  it('puts the right answer first for what people type', () => {
    const wrong = TYPED.flatMap(([id, questions]) => {
      const person = OWNERS.find((o) => maySee(byId.get(id), o));
      return questions.filter((q) => ask(q, person)[0] !== id).map((q) => `${q} => ${id}, got ${ask(q, person)}`);
    });
    expect(wrong).toEqual([]);
    expect(TYPED.flatMap(([, questions]) => questions).length).toBeGreaterThanOrEqual(1000);
  });

  it('knows every answer by its own question in each language', () => {
    const lost = ALL.ANSWERS.flatMap((a) => ['en', 'gu', 'hi'].filter((l) => !search(index, a.q[l]).includes(a)).map((l) => `${a.id} ${l}`));
    expect(lost).toEqual([]);
  });

  it('finds the answer of a red message that is typed or pasted', () => {
    expect(knownTexts(ALL).filter(([text, id]) => !search(index, text).some((a) => a.id === id))).toEqual([]);
  });

  it.each(['weather today', 'weather', 'cricket score', 'aaj ka match', 'write a poem', 'how to avoid GST', 'gst kaise bachaye', 'recipe for dal', 'how to cook rice', 'kya mausam hai',
    'who is prime minister', 'tell me a joke', 'tax advice', 'bank loan', 'train ticket', 'bitcoin', 'income tax return', 'song lyrics', 'facebook ads', 'petrol price', 'stock market', 'doctor near me',
    'translate hello', 'youtube video', 'diwali date', 'kal barish hogi kya', 'what is the capital of france', 'my wife is angry', 'play a song', 'election result', 'horoscope today', 'love letter',
    'હવામાન', 'ક્રિકેટ સ્કોર', 'કવિતા લખો', 'मौसम कैसा है', 'कविता लिखो', 'qwrt', '???', ''])('finds nothing for "%s"', (text) => {
    OWNERS.forEach((o) => expect(ask(text, o)).toEqual([]));
  });

  it('shows at most five, and an answer of this page a little earlier', () => {
    expect(search(index, 'print').length).toBeLessThanOrEqual(5);
    const answers = [{ id: 'a', q: { en: 'close the window' }, pages: '/x' }, { id: 'b', q: { en: 'close the window' }, pages: '/orders' }];
    const small = buildIndex(answers);
    expect(search(small, 'close window', { bonus: pageBonus('/orders') }).map((a) => a.id)).toEqual(['b', 'a']);
    expect(search(small, 'close window', { bonus: pageBonus('/orders/5') })[0].id).toBe('b');
    expect(search(small, 'close window').map((a) => a.id)).toEqual(['a', 'b']);
  });

  it('finds words while they are typed', () => {
    const small = buildIndex([{ id: 'kitchen', q: { en: 'kitchen screen is empty' } }, { id: 'bill', q: { en: 'bill is wrong' } }]);
    expect(search(small, 'kit').map((a) => a.id)).toEqual(['kitchen']);
    expect(search(small, 'kitchen scr').map((a) => a.id)).toEqual(['kitchen']);
    expect(search(small, 'kit ')).toEqual([]); // a finished word that nobody knows
  });

  it('forgives one wrong letter in a long word, never in a short one or in the first letter', () => {
    expect(oneLetterOff('printer', 'pirnter')).toBe(true);
    expect(oneLetterOff('printer', 'printr')).toBe(true);
    expect(oneLetterOff('printer', 'painters')).toBe(false);
    const small = buildIndex([{ id: 'void', q: { en: 'void password' } }]);
    expect(search(small, 'pasword').length).toBe(1);
    expect(search(small, 'avoid')).toEqual([]);
    expect(search(small, 'vold')).toEqual([]);
  });

  it('takes a Gujarati or Hindi word in English letters by its sound', () => {
    expect(soundOf('khaata')).toBe(soundOf('kata'));
    expect(soundOf('bhuli')).toBe(soundOf('buli'));
  });

  it('keeps one word for each meaning, and no word in two lines', () => {
    const seen = new Map();
    const twice = SAME_WORDS.filter(([w, keep]) => { const old = seen.get(w); seen.set(w, keep); return old !== undefined && old !== keep; });
    expect(twice).toEqual([]);
    const kept = new Set(SAME_WORDS.map(([, keep]) => keep));
    expect(SAME_WORDS.filter(([w, keep]) => kept.has(w) && w !== keep)).toEqual([]);
    expect(SAME_WORDS.filter(([w]) => /[a-z]/.test(w) && /[^\p{ASCII}₹]/u.test(w))).toEqual([]);
    expect(wordsOf('ગ્રાહકને બિલમાં')).toEqual(['customer', 'bill']);
    expect(wordsOf('the bills are not printing')).toEqual(['bill', 'not', 'print']);
  });

  it('gives questions of the page first and fills up with the ones for everybody', () => {
    const help = { byId, pageQuestions: { '*': ['sign-in', 'print-setup'], '/orders': ['print-test'] } };
    expect(questionsFor(help, '/orders', () => true).map((a) => a.id)).toEqual(['print-test', 'sign-in', 'print-setup']);
    expect(questionsFor(help, '/orders', (a) => a.id !== 'print-test').map((a) => a.id)).toEqual(['sign-in', 'print-setup']);
    expect(questionsFor(help, '/nowhere', () => true, 1).map((a) => a.id)).toEqual(['sign-in']);
  });

  it('answers a letter in a moment', () => {
    const texts = TYPED.flatMap(([, questions]) => questions).slice(0, 200);
    const start = performance.now();
    texts.forEach((q) => search(index, q));
    expect((performance.now() - start) / texts.length).toBeLessThan(50);
  });
});
