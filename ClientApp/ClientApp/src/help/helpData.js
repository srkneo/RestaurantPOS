import { LANGUAGES, translate } from '../i18n/I18nContext';
import { fetchAnswers, keptAnswers, withAdded } from './helpAdded';
import { buildIndex, wordsOf } from './helpSearch';

// The answers are a file of their own: the browser gets it when Help is opened the first time, so no page becomes slower.
// The service worker saves it with the other files of the POS, so Help works without internet too.
let ready = null;

// A message or a setting is known by its text in every language. A name of one word ("Name", "Type") says too little.
const inEveryLanguage = ([key, id]) => LANGUAGES.map((l) => [translate(l.code, key), id]);
export const knownTexts = ({ MESSAGES, SETTINGS }) => [...MESSAGES, ...SETTINGS.filter(([key]) => wordsOf(translate('en', key)).length > 1)].flatMap(inEveryLanguage);

async function build() {
  const all = await import('./answers/index.js');
  const answers = withAdded(all.ANSWERS, keptAnswers());
  return { index: buildIndex(answers, knownTexts(all)), byId: new Map(answers.map((a) => [a.id, a])), pageQuestions: all.PAGE_QUESTIONS };
}

export function loadHelp() {
  if (!ready) {
    const loading = build();
    ready = loading;
    // A failed load is not kept, so the next try can work.
    loading.catch(() => { if (ready === loading) ready = null; });
  }
  return ready;
}

// Looks for added answers that are new. The new help, or null when nothing changed.
export async function refreshHelp() {
  if (!await fetchAnswers()) return null;
  ready = null;
  return loadHelp();
}

// The most useful questions of the page the person is on, then the ones for everybody.
export function questionsFor(help, path, may, limit = 6) {
  const page = Object.keys(help.pageQuestions).filter((p) => path === p || path.startsWith(`${p}/`)).sort((a, b) => b.length - a.length)[0];
  const ids = [...(help.pageQuestions[page] ?? []), ...help.pageQuestions['*']];
  return [...new Set(ids)].map((id) => help.byId.get(id)).filter((a) => a && may(a)).slice(0, limit);
}

export const pageBonus = (path) => (answer) => ((answer.pages ?? '').split(' ').some((p) => p && (path === p || path.startsWith(`${p}/`))) ? 0.04 : 0);
