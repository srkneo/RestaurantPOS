import { describe, expect, it } from 'vitest';
import * as ALL from '../answers';
import { readFeedback } from './feedbackRead';

describe('HELP5 when somebody tells us something', () => {
  it.each([
    ['I found a problem', 'problem'], ['bill print is too small, please repair', 'problem'], ['I have a small problem with the printer', 'problem'], ['there is a bug in the khata page', 'problem'],
    ['please fix the total on the phone', 'problem'], ['We want to report a mistake in the gst report', 'problem'], ['report a problem', 'problem'],
    ['I have an idea', 'idea'], ['I have a suggestion for the kitchen screen', 'idea'], ['please add an option to print two copies', 'idea'], ['it would be nice if the screen was dark', 'idea'],
    ['send feedback', 'other'], ['I want to give feedback about the menu page', 'other'],
    ['બિલ પ્રિન્ટમાં સમસ્યા છે', 'problem'], ['મને તકલીફ છે, બિલ નાનું છપાય છે', 'problem'], ['પ્લીઝ આ પેજ ઠીક કરો', 'problem'], ['મારી પાસે એક આઇડિયા છે', 'idea'],
    ['बिल प्रिंट में दिक्कत है', 'problem'], ['एक समस्या मिली', 'problem'], ['कृपया यह पेज ठीक करें', 'problem'], ['मेरा एक सुझाव है', 'idea'],
    ['bill print ma taklif chhe', 'problem'], ['printer me dikkat hai', 'problem'], ['please aa page sudhari aapo', 'problem'], ['ek suggestion hai', 'idea'],
  ])('"%s" is a %s', (text, kind) => {
    expect(readFeedback(text)).toMatchObject({ kind, text });
  });

  it('knows what may be a question too, so that the ready answers stay first', () => {
    ['printer me dikkat hai', 'there is a problem with the printer', 'બિલ પ્રિન્ટમાં સમસ્યા છે'].forEach((text) => expect(readFeedback(text).low, text).toBe(true));
    ['I found a problem', 'bill print is too small, please repair', 'there is a problem, please fix it', 'send feedback'].forEach((text) => expect(readFeedback(text).low, text).toBe(false));
  });

  it.each(['', 'bug', 'how do I report a problem', 'why is there a problem with the bill?', 'what is a problem', 'cancel order 45', 'cancel order 45 please', 'please change the price of tea to 20', 'please add 2 tea to order 45',
    'bill not printing', 'printer problem', 'gst', 'price of tea', 'add staff', 'milk expense was 50 not 500', 'કેવી રીતે સમસ્યા જણાવું', 'समस्या कैसे बताऊँ', 'બિલ છપાતું નથી', 'kem problem chhe'])('"%s" is not', (text) => {
    expect(readFeedback(text)).toBeNull();
  });

  it('no question of a ready answer is taken for feedback', () => {
    const taken = ALL.ANSWERS.flatMap((a) => ['en', 'gu', 'hi'].map((l) => a.q[l]).filter((q) => readFeedback(q)));
    expect(taken).toEqual([]);
  });

  it('keeps the words exactly, also signs and lines', () => {
    const text = '  I found a problem: <b>total</b> & "tax"\nsecond line  ';
    expect(readFeedback(text)).toMatchObject({ kind: 'problem', text: text.trim() });
  });
});
