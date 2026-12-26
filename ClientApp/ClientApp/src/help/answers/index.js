import start from './start';
import signin from './signin';
import store from './store';
import print from './print';
import words from './words';
import shoppc from './shoppc';
import menu from './menu';
import orders from './orders';
import kitchen from './kitchen';
import bills from './bills';
import office from './office';
import counter from './counter';
import grocery from './grocery';
import { messages, settings } from '../help-coverage.json';
import { PAGE_QUESTIONS } from './pageQuestions';

// HELP1: every answer once. An answer is { id, for, roles, pages, to, q, words, steps }:
//   for    features that have to be on, as the menu uses them; also "food", "retail", "pc" (shop PC) and "cloud"
//   roles  who may see it (empty = everybody); pages  where it is useful; to  the page of its button
//   q      the question, words  what people type (between ;), steps  2 to 6 bullets; {key} is a name on the screen, {@/page} the way to it.
// Never write a step that you have not seen in the code. After a change run the tests in src/help.
export const ANSWERS = [...signin, ...store, ...print, ...shoppc,
  ...menu, ...orders, ...kitchen, ...bills, ...office, ...counter, ...grocery, ...words, ...start];

// Typing or pasting a red message, or the name of a setting, finds its answer too: [text or text key, answer id].
export const MESSAGES = messages.map((m) => [m.key ?? m.text, m.answer]);
export const SETTINGS = settings.filter((s) => s.answer).map((s) => [s.key, s.answer]);
export { PAGE_QUESTIONS };
