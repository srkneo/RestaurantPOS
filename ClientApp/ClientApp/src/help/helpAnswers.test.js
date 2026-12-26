// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import { moduleRoute } from '../modules/registry';
import { ANSWERS, PAGE_QUESTIONS } from './answers';
import { pages } from './coverageLists';
import { namesOf, PAGE_NAMES, pageKey, pageWay, plainStep } from './helpSteps';

// HELP1: what every ready answer must be, in all three languages. A renamed button, a moved page or a missing translation
// fails here and not at a till.
const TEXTS = { en, gu, hi };
const LANGS = Object.keys(TEXTS);
const inLang = (step, lang) => (typeof step === 'string' ? step : step[lang]);
const every = (check) => ANSWERS.flatMap((a) => check(a).map((problem) => `${a.id}: ${problem}`));

describe('HELP1 ready answers', () => {
  it('has every id once', () => {
    const ids = ANSWERS.map((a) => a.id);
    expect(ids.filter((id, n) => ids.indexOf(id) !== n)).toEqual([]);
    expect(ids.filter((id) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))).toEqual([]);
  });

  it('has the question and every step in English, Gujarati and Hindi', () => {
    expect(every((a) => [
      ...LANGS.filter((l) => !a.q[l]?.trim()).map((l) => `no question in ${l}`),
      ...a.steps.flatMap((s, n) => (typeof s === 'string' ? [] : LANGS.filter((l) => !s[l]?.trim()).map((l) => `step ${n + 1} has no ${l}`))),
    ])).toEqual([]);
  });

  it('is written in the letters of its language, not left in English', () => {
    const letters = { gu: /[\u0A80-\u0AFF]/, hi: /[\u0900-\u097F]/ };
    expect(every((a) => Object.entries(letters).flatMap(([l, has]) => [
      ...(has.test(a.q[l]) ? [] : [`question in ${l}`]),
      ...a.steps.filter((s) => typeof s !== 'string' && /[a-z]{4}/i.test(s[l].replace(/\{[^}]+\}|Bluetooth/g, '')) && !has.test(s[l])).map((s) => `${l}: ${s[l]}`),
    ]))).toEqual([]);
  });

  it('has 2 to 6 short steps, and says at the end what the person sees', () => {
    const long = (text) => text.replace(/\{[^}]+\}/g, 'x').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
    expect(every((a) => [
      ...(a.steps.length < 2 || a.steps.length > 6 ? [`${a.steps.length} steps`] : []),
      ...a.steps.filter((s) => long(inLang(s, 'en')) > 15).map((s) => `too long: ${inLang(s, 'en')}`),
      ...(a.steps.some((s) => inLang(s, 'en').includes('→')) && !inLang(a.steps.at(-1), 'en').startsWith('You see') ? ['no "You see: ..." at the end'] : []),
    ])).toEqual([]);
  });

  it('uses only names that are on the screen in every language', () => {
    expect(every((a) => a.steps.flatMap((s) => LANGS.flatMap((l) => namesOf(inLang(s, l)).flatMap((name) => {
      if (name.startsWith('@')) return name.slice(1).split('|').filter((path) => !pageKey(path)).map((path) => `no name for the page ${path}`);
      return TEXTS[l][name] === undefined || /\{/.test(TEXTS[l][name]) ? [`${l}: ${name}`] : [];
    }))))).toEqual([]);
    expect(Object.values(PAGE_NAMES).filter((key) => LANGS.some((l) => TEXTS[l][key] === undefined))).toEqual([]);
  });

  it('opens only pages that exist', () => {
    const all = pages();
    const there = (path) => all.includes(path) || moduleRoute(path)?.path === path;
    expect(every((a) => [...(a.to ?? '').split(' '), ...(a.pages ?? '').split(' ')].filter((p) => p && !there(p)))).toEqual([]);
    const ids = new Set(ANSWERS.map((a) => a.id));
    expect(Object.keys(PAGE_QUESTIONS).filter((p) => p !== '*' && !there(p))).toEqual([]);
    expect(Object.values(PAGE_QUESTIONS).flat().filter((id) => !ids.has(id))).toEqual([]);
    expect(PAGE_QUESTIONS['*'].length).toBeGreaterThanOrEqual(6);
  });

  it('knows only roles and features that exist', () => {
    const roles = ['admin', 'manager', 'cashier', 'waiter', 'kitchen', 'platform'];
    expect(every((a) => (a.roles ?? '').split(' ').filter((r) => r && !roles.includes(r)))).toEqual([]);
  });

  it('puts the names into the steps as they are on the screen', () => {
    const t = (key) => en[key];
    const texts = ANSWERS.flatMap((a) => a.steps.map((s) => plainStep(inLang(s, 'en'), t)));
    expect(texts.filter((x) => /[{}]|undefined/.test(x))).toEqual([]);
    expect(pageWay('/nowhere', t)).toEqual(['/nowhere']);
  });

  it('never has a phone number or a web address (only an example of the shop PC in the shop)', () => {
    const all = ANSWERS.flatMap((a) => LANGS.flatMap((l) => [a.q[l], ...a.steps.map((s) => inLang(s, l))].map((x) => [a.id, x])));
    expect(all.filter(([, x]) => /https?:|www\.|\d{8,}/.test(x.replace('http://192.168.1.20', '')))).toEqual([]);
  });
});
