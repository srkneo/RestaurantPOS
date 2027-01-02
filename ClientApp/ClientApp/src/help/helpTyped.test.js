import { describe, expect, it } from 'vitest';
import * as ALL from './answers';
import { knownTexts } from './helpData';
import { buildIndex, search } from './helpSearch';

// HELPTYPE1 (owner, 29 Dec 2026): a half question must already show the questions that go on like it.
const index = buildIndex(ALL.ANSWERS, knownTexts(ALL));
const ask = (text) => search(index, text).map((a) => a.q.en);

describe('HELPTYPE1 help while somebody is typing', () => {
  it('the two photos of the owner: "how do i" shows questions, "how do i cancel" the ones about cancelling first', () => {
    expect(ask('how do i')).toHaveLength(5);
    ask('how do i').forEach((q) => expect(q).toMatch(/How do I/));
    expect(ask('how do i c').length).toBeGreaterThan(0);
    ask('how do i cancel').slice(0, 3).forEach((q) => expect(q).toMatch(/how do i cancel/i));
    expect(ask('how do i cancel')[0]).not.toMatch(/who changed/);
  });

  it('no question of ours (every twentieth is tried) is ever without an answer while it is typed, letter by letter, in all three languages', () => {
    const empty = ALL.ANSWERS.filter((_, n) => n % 20 === 0).flatMap((a) => Object.values(a.q)).flatMap((q) => Array.from({ length: q.length }, (_, n) => q.slice(0, n + 1)).filter((part) => /[\p{L}\p{N}]/u.test(part) && ask(part).length === 0));
    expect(empty).toEqual([]);
  }, 600_000); // on a busy PC this is slow, and not wrong

  it('the question itself is in the list long before it is complete', () => {
    const late = ALL.ANSWERS.filter((a) => a.q.en.length > 20).filter((a) => !search(index, a.q.en.slice(0, Math.ceil(a.q.en.length * 0.75))).includes(a));
    expect(late.length / ALL.ANSWERS.length).toBeLessThan(0.02);
  });

  it('a page and a role count here too, and other subjects still find nothing (negative)', () => {
    const [only] = search(index, 'how do i');
    expect(search(index, 'how do i', { may: (a) => a === only })).toEqual([only]);
    const last = ALL.ANSWERS.findLast((a) => a.q.en.startsWith('How do I'));
    expect(search(index, 'how do i', { bonus: (a) => (a === last ? 0.04 : 0) })[0]).toBe(last);
    ['weather today', 'how do i cook rice', '...', 'how do i zz'].forEach((text) => expect(ask(text)).toEqual([]));
  });
});
