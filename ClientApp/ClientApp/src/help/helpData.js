import { LANGUAGES, translate } from '../i18n/I18nContext';
import { buildIndex, wordsOf } from './helpSearch';

// The answers are a file of their own: the browser gets it when Help is opened the first time, so no page becomes slower.
// The service worker saves it with the other files of the POS, so Help works without internet too.
let ready = null;

// A message or a setting is known by its text in every language. A name of one word ("Name", "Type") says too little.
const inEveryLanguage = ([key, id]) => LANGUAGES.map((l) => [translate(l.code, key), id]);
export const knownTexts = ({ MESSAGES, SETTINGS }) => [...MESSAGES, ...SETTINGS.filter(([key]) => wordsOf(translate('en', key)).length > 1)].flatMap(inEveryLanguage);

export function loadHelp() {
  if (!ready) {
    const loading = import('./answers/index.js').then((all) => ({
      index: buildIndex(all.ANSWERS, knownTexts(all)), byId: new Map(all.ANSWERS.map((a) => [a.id, a])), pageQuestions: all.PAGE_QUESTIONS,
    }));
    ready = loading;
    // A failed load is not kept, so the next try can work.
    loading.catch(() => { if (ready === loading) ready = null; });
  }
  return ready;
}

// The most useful questions of the page the person is on, then the ones for everybody.
export function questionsFor(help, path, may, limit = 6) {
  const page = Object.keys(help.pageQuestions).filter((p) => path === p || path.startsWith(`${p}/`)).sort((a, b) => b.length - a.length)[0];
  const ids = [...(help.pageQuestions[page] ?? []), ...help.pageQuestions['*']];
  return [...new Set(ids)].map((id) => help.byId.get(id)).filter((a) => a && may(a)).slice(0, limit);
}

export const pageBonus = (path) => (answer) => ((answer.pages ?? '').split(' ').some((p) => p && (path === p || path.startsWith(`${p}/`))) ? 0.04 : 0);
