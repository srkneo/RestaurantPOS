import signin from './signin';
import print from './print';
import { PAGE_QUESTIONS } from './pageQuestions';

// HELP1: every answer once. An answer is { id, for, roles, pages, to, q, words, steps }:
//   for    features that have to be on, as the menu uses them; also "food", "retail", "pc" (shop PC) and "cloud"
//   roles  who may see it (empty = everybody); pages  where it is useful; to  the page of its button
//   q      the question, words  what people type (between ;), steps  2 to 6 bullets; {key} is a name on the screen, {@/page} the way to it.
// Never write a step that you have not seen in the code. After a change run the tests in src/help.
export const ANSWERS = [...signin, ...print];

export { PAGE_QUESTIONS };
