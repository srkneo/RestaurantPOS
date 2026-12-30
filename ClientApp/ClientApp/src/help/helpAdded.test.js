// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAnswers, keptAnswers, toAnswer, withAdded } from './helpAdded';
import { buildIndex, search } from './helpSearch';
import { stepsOf } from './helpSteps';
import { keepQuestion, sendWaiting } from './helpQuestions';

const SENT = { id: 'dark-mode', q: { en: 'Is there a dark mode?', gu: 'ડાર્ક મોડ છે?', hi: null }, words: 'night; black screen', steps: { en: ['Settings -> Screen', 'You see: a dark page.'], gu: ['સેટિંગ → સ્ક્રીન', 'ઘાટું પેજ.'], hi: null }, types: [] };
let answer;
beforeEach(() => {
  localStorage.clear();
  answer = { ok: true, status: 200, json: async () => ({ answers: [SENT] }) };
  vi.stubGlobal('fetch', vi.fn(async () => { if (!answer) throw new TypeError('no internet'); return answer; }));
});
afterEach(() => vi.unstubAllGlobals());

describe('HELP1c added answers', () => {
  it('are kept on the device and are there without internet', async () => {
    expect(await fetchAnswers()).toBe(true);
    expect(await fetchAnswers()).toBe(false); // nothing new
    answer = null;
    expect(await fetchAnswers()).toBe(false);
    expect(keptAnswers().map((a) => a.id)).toEqual(['dark-mode']);
    answer = { ok: true, status: 200, json: async () => ({ answers: [] }) };
    expect(await fetchAnswers()).toBe(true); // switched off by the platform owner
    expect(keptAnswers()).toEqual([]);
  });

  it('show English where Gujarati or Hindi is empty, and names between arrows in bold', () => {
    const a = toAnswer(SENT);
    expect(a.q).toEqual({ en: SENT.q.en, gu: SENT.q.gu, hi: SENT.q.en });
    expect(stepsOf(a, 'hi', (k) => k).map((parts) => parts.map((p) => p.text).join(''))).toEqual(['Settings → Screen', 'You see: a dark page.']);
    expect(stepsOf(a, 'gu', (k) => k)[0]).toEqual([{ text: 'સેટિંગ', bold: true }, { text: ' → ', bold: false }, { text: 'સ્ક્રીન', bold: true }]);
  });

  it('leave out what is broken, also in the store of the browser', () => {
    [undefined, {}, { ...SENT, id: '' }, { ...SENT, q: {} }, { ...SENT, steps: { en: ['one'] } }].forEach((x) => expect(toAnswer(x)).toBeNull());
    localStorage.setItem('pos-help-added', '{broken');
    expect(keptAnswers()).toEqual([]);
    localStorage.setItem('pos-help-added', '{"a":1}');
    expect(keptAnswers()).toEqual([]);
  });

  it('take the place of a tested answer with the same id, on its page and for its people', () => {
    const tested = [{ id: 'dark-mode', roles: 'admin', to: '/admin/settings', q: { en: 'old' }, steps: ['old', 'old'] }, { id: 'other', q: { en: 'other' }, steps: [] }];
    const all = withAdded(tested, [toAnswer(SENT), toAnswer({ ...SENT, id: 'new-one' })]);
    expect(all.map((a) => a.id)).toEqual(['dark-mode', 'other', 'new-one']);
    expect(all[0]).toMatchObject({ roles: 'admin', to: '/admin/settings', added: true, q: { en: SENT.q.en } });
  });

  it('stay fast with 5,000 answers', () => {
    const words = 'bill order table price stock khata scan label print offer staff shift report token guest coupon refund expiry batch supplier'.split(' ');
    const many = Array.from({ length: 5000 }, (_, n) => toAnswer({
      ...SENT, id: `a-${n}`, q: { en: `How do I ${words[n % 20]} the ${words[(n * 7) % 20]} number ${n}?`, gu: `બિલ ${n} કેવી રીતે?` }, words: `${words[(n * 3) % 20]} ${words[(n * 11) % 20]}; topic${n} help`,
    }));
    const index = buildIndex(many);
    const typed = 'how do i print the bill for topic4321';
    const times = [];
    for (let n = 1; n <= typed.length; n += 1) {
      const start = performance.now();
      search(index, typed.slice(0, n), { limit: 20 });
      times.push(performance.now() - start);
    }
    expect(search(index, 'topic4321')[0].id).toBe('a-4321');
    expect(times.sort((a, b) => a - b)[Math.floor(times.length / 2)]).toBeLessThan(200);
  });
});

describe('HELP1c kept questions', () => {
  const asked = { text: 'Why is order 9876543210 red?', language: 'en', page: '/orders' };
  const bodies = () => fetch.mock.calls.map(([, init]) => JSON.parse(init.body));

  it('are sent without the long number', async () => {
    await keepQuestion(asked);
    expect(bodies()).toEqual([{ text: 'Why is order red?', language: 'en', page: '/orders', answerId: null }]);
    await keepQuestion({ ...asked, text: ' 98765 43210 ' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('wait on the device without internet, at most 20, and go out later in order', async () => {
    answer = null;
    for (let n = 1; n <= 22; n += 1) await keepQuestion({ ...asked, text: `question ${n}` });
    await sendWaiting(); // still no internet
    answer = { ok: true, status: 204 };
    fetch.mockClear();
    await sendWaiting();
    expect(bodies().map((b) => b.text)).toEqual(Array.from({ length: 20 }, (_, n) => `question ${n + 3}`));
    fetch.mockClear();
    await sendWaiting();
    expect(fetch).not.toHaveBeenCalled();
    answer = { ok: false, status: 403 }; // refused for good: not kept for ever
    await keepQuestion(asked);
    expect(localStorage.getItem('pos-help-unsent')).toBeNull();
  });
});
