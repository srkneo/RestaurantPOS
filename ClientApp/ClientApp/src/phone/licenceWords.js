// OFFA9: one sentence for the state of the licence (licence.js), the same on the line above the pages and on the page Licence.
const NAME = { trial: 'payTrial', active: 'payActive', ending: 'payEnding', grace: 'payGrace', check: 'payCheck', refused: 'payRefused', ended: 'payEnded' };
export const dayText = (lang, at) => (at ? new Date(at).toLocaleDateString({ gu: 'gu-IN', hi: 'hi-IN' }[lang] ?? 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '');
export function licenceWords(w, lang, licence) {
  const words = w(NAME[licence.state], { days: licence.lockDays ?? licence.daysLeft, date: dayText(lang, licence.paidUntil), why: licence.refusal ?? '' });
  return licence.state === 'ended' && licence.refusal ? `${licence.refusal} ${words}` : words;
}
