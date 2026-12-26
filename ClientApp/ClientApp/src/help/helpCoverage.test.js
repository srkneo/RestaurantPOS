import { describe, expect, it } from 'vitest';
import coverage from './help-coverage.json';
import en from '../i18n/en.json';
import { ANSWERS } from './answers';
import { guideParts, manualParts, pages, screenMessages, serverMessages, settings } from './coverageLists';

// HELP1: every page, setting, part of the user guide, refusal and part of the test plans has an answer, or a reason why not.
// The lists come from the code. When this test fails after a change, it prints the lines that are missing: put them into
// help-coverage.json, with the id of an answer in place of the reason where there is one ("answers": ["id"] for a page,
// "answer": "id" for the others; a message with an answer goes under "messages"). Lines of texts that are gone may stay (another release may still have them).
const ids = new Set(ANSWERS.map((a) => a.id));
const messages = [...coverage.messages, ...coverage.messagesWithoutAnswer];
const names = (list, name) => new Set(list.map((x) => x[name]).filter(Boolean));
const missing = (wanted, list, name, file) => {
  const known = names(list, name);
  return wanted.filter((x) => !known.has(x)).map((x) => `help-coverage.json, "${file}": ${JSON.stringify({ [name]: x, reason: 'why no answer is needed' })}`);
};

describe('HELP1 coverage', () => {
  it('has every page of the app', () => expect(missing(pages(), coverage.pages, 'page', 'pages')).toEqual([]));
  it('has every setting', () => expect(missing(settings(), coverage.settings, 'key', 'settings')).toEqual([]));
  it('has every heading and every question of the user guide', () => expect(missing(guideParts(), coverage.guide, 'part', 'guide')).toEqual([]));
  it('has every message on the screen', () => expect(missing(screenMessages(), messages, 'key', 'messagesWithoutAnswer')).toEqual([]));
  it('has every refusal of the server', () => expect(missing(serverMessages(), messages, 'text', 'messagesWithoutAnswer')).toEqual([]));
  it('has every part of the manual test plans', () => expect(missing(manualParts(), coverage.manualTests, 'part', 'manualTests')).toEqual([]));

  it('really reads the code: the lists are not empty', () => {
    const least = [[pages(), 60], [settings(), 150], [guideParts(), 100], [screenMessages(), 80], [serverMessages(), 400], [manualParts(), 40]];
    least.forEach(([list, count]) => expect(list.length).toBeGreaterThanOrEqual(count));
    expect(pages()).toContain('/pos');
    expect(serverMessages()).toContain('Take the payment first.');
  });

  it('has an answer that exists or a reason in every line, once', () => {
    const all = Object.entries(coverage).flatMap(([part, list]) => list.map((x) => [part, x]));
    const wrong = all.filter(([, x]) => {
      const answers = x.answers ?? (x.answer ? [x.answer] : []);
      return answers.some((id) => !ids.has(id)) || (answers.length > 0) === Boolean(x.reason?.trim()) || (x.answers?.length ?? 1) > 3;
    });
    expect(wrong).toEqual([]);
    const lines = all.map(([part, x]) => `${part.replace('WithoutAnswer', '')} ${x.page ?? x.key ?? x.text ?? x.part ?? x.problem}`);
    expect(lines.filter((l, n) => lines.indexOf(l) !== n)).toEqual([]);
    expect(coverage.messages.filter((m) => m.key && !(m.key in en)).length).toBeLessThan(40);
  });

  it('has the troubles with printer, scanner, drawer and scale', () => {
    expect(coverage.devices.length).toBeGreaterThanOrEqual(25);
    ['printer', 'scanner', 'drawer', 'scale'].forEach((word) => expect(coverage.devices.some((d) => d.problem.toLowerCase().includes(word))).toBe(true));
  });
});
