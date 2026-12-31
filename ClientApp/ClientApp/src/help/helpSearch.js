import { SAME_WORDS } from './helpWords';
import { withTyped } from './helpTyped';

// HELP1a (24 Dec 2026): finds the ready answer for a typed question. Own code: no package, no server call and no AI, so it can
// only show an answer that we wrote and tested. The word index is built once; a letter typed after that only looks words up.
const MARKS = /[‌‍़઼]/g; // joiners and the dot under a letter: people leave them out
const SPLIT = /[^\p{L}\p{M}\p{N}]+/u;

// Small words that say nothing about the subject, in English, Gujarati, Hindi and both typed in English letters.
const SMALL = new Set((
  'a an the is are was be been do does did done am i im my me we our us you your it its this that these those to of in on for from with at by as and or if so then there here '
  + 'how what where when why which who whose can could will would shall should may must please pls tell say says about any some just only again now get gets got have has had want wants need needs know see seen show shows '
  + 'mane mari maru mara mare amne amaru ame tame tamne tamaru hu che chhe chhu chu chho nu ne na ni no thi ma mathi par par ane ke pan shu shum su kem kevi kevu keva rite kai kaya kayu kyare kya kyan karvu karvi karvo karu karva kare kari karo thay thai thayu thaye thatu thati hoy joie joiye joye jovu levu rakhvu '
  + 'mujhe mera meri mere hum hamara humko aap aapka main mai hai hain hu ho hota hoti hua hui tha ka ki ke ko se mein me aur ya par bhi kya kyu kyun kyon kaise kaisa kaha kahan kab kaun konsa karna karni kare karu karein kiya karo kar raha rahi rahe jata jati jaye gaya gayi chahiye wala wali dekhna dekhu '
  + 'શું કેમ કેવી કેવું કેવા રીતે ક્યાં ક્યારે કઈ કયા કયું કોણ છે છું છો હું મને મારું મારી મારા મારે અમે અમારું તમે આ તે એ ને નું ની ના નો થી માં પર અને કે પણ હોય થાય થયું કરું કરવું કરવા કરે કરી કરો જોઈએ જોઉં લઉં મૂકું માટે એવું તો જ '
  + 'क्या क्यों कैसे कैसा कैसी कहाँ कहां कब कौन कौनसा है हैं हूँ हूं हो होता होती हुआ मैं मुझे मेरा मेरी मेरे हम हमें हमारा आप यह ये वह वो का की के को से में पर और या भी तो ही करूँ करूं करना करने करें करे किया जाए जाता चाहिए देखूँ देखूं लिए इस उस'
).split(' ').map(norm));

const SAME = new Map(SAME_WORDS.map(([w, keep]) => [norm(w), keep]));

export function norm(text) {
  return String(text ?? '').normalize('NFD').replace(MARKS, '').normalize('NFC').toLowerCase();
}

// "Printing" and "bills" find "print" and "bill". Only English endings, and never so short that two words become one.
function stem(word) {
  if (!/^[a-z]+$/.test(word) || word.length < 5) return word.length === 4 && /[^s]s$/.test(word) && /^[a-z]+$/.test(word) ? word.slice(0, -1) : word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) return undouble(word.slice(0, -3));
  if (word.endsWith('ed') && word.length > 5) return undouble(word.slice(0, -2));
  if (/[^su]s$/.test(word)) return word.slice(0, -1);
  return word;
}
const undouble = (w) => (/([bdgmnprt])\1$/.test(w) ? w.slice(0, -1) : w);

// Gujarati writes small words onto the noun ("બિલમાં", "ગ્રાહકને"): the word without its ending is the one to look for.
const ENDINGS = /^([\u0A80-\u0AFF]{2,}?)(માંથી|માં|ને|નું|ની|નો|ના|થી|એ)$/u;
const bare = (word) => (word.match(ENDINGS)?.[1] ?? word).replace(/્$/, '');

// The words of a text that count. An "a" that is a small word stays out, unless nothing else is left ("what is this").
function keep(w) {
  const same = SAME.get(w);
  if (same) return same;
  const short = /^[a-z]+$/.test(w) ? stem(w) : bare(w);
  return SAME.get(short) ?? short;
}
export function wordsOf(text) {
  const all = norm(text).split(SPLIT).filter(Boolean);
  return [...new Set(all.filter((w) => !SMALL.has(w)).map(keep).filter((w) => w && !SMALL.has(w)))];
}

// Every word of a text in its order, also the small ones: as typed, and the word that the search keeps for it.
export const tokensOf = (text) => norm(text).split(SPLIT).filter(Boolean).map((raw) => ({ raw, word: keep(raw) }));

// How a word in English letters sounds: "khaata", "khata" and "kaata" are typed for the same word.
export const soundOf = (w) => w.replace(/w/g, 'v').replace(/ph/g, 'f').replace(/z/g, 'j').replace(/([kgcjtdpbs])h+/g, '$1').replace(/ee|ii|y/g, 'i').replace(/oo|uu/g, 'u')
  .replace(/(.)\1+/g, '$1').replace(/(?<=.)[aeiou]+$/, '');

const wholeOf = (text) => norm(text).split(SPLIT).filter(Boolean).join(' ');

// One wrong, missing, extra or swapped letter. The search also wants the same first letter: "avoid" is not "void".
export function oneLetterOff(a, b) {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (l.length - s.length > 1) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i += 1;
  if (s.length === l.length) {
    return s.slice(i + 1) === l.slice(i + 1) || (s[i] === l[i + 1] && s[i + 1] === l[i] && s.slice(i + 2) === l.slice(i + 2));
  }
  return s.slice(i) === l.slice(i + 1);
}

// Every way a question is known: the question itself in each language, the words people type, and the message on the screen.
function phrasesOf(answer) {
  const words = Object.values(answer.words ?? {}).flatMap((w) => String(w).split(';'));
  return [...Object.values(answer.q), ...words].filter((p) => p && p.trim());
}

// answers: [{ id, q: { en, gu, hi }, words: { en, gu, hi } }]; messages: [text, id] of red messages that an answer explains.
export function buildIndex(answers, messages = []) {
  const at = new Map(answers.map((a, n) => [a.id, n]));
  const phrases = []; // { answer, words: Set size, total }
  const posts = new Map(); // word -> phrase numbers
  const inAnswers = new Map(); // word -> how many answers have it
  const last = new Map();
  const exact = new Map(); // the whole text as typed -> answers; "What is GST?" is not "GST settings"
  const add = (answer, text) => {
    const words = wordsOf(text);
    const whole = wholeOf(text);
    if (!exact.has(whole)) exact.set(whole, new Set());
    exact.get(whole).add(answer);
    if (words.length === 0) return;
    const n = phrases.length;
    phrases.push({ answer, words, total: 0 });
    for (const w of words) {
      if (!posts.has(w)) posts.set(w, []);
      posts.get(w).push(n);
      if (last.get(w) !== answer) {
        last.set(w, answer);
        inAnswers.set(w, (inAnswers.get(w) ?? 0) + 1);
      }
    }
  };
  answers.forEach((a, n) => phrasesOf(a).forEach((p) => add(n, p)));
  for (const [text, id] of messages) if (at.has(id)) add(at.get(id), text);
  const weight = (w) => Math.log(1 + answers.length / (inAnswers.get(w) ?? 0.5));
  for (const p of phrases) p.total = p.words.reduce((s, w) => s + weight(w), 0);
  const byLength = new Map();
  for (const w of posts.keys()) {
    if (!byLength.has(w.length)) byLength.set(w.length, []);
    byLength.get(w.length).push(w);
  }
  const bySound = new Map();
  for (const w of posts.keys()) {
    if (!/^[a-z]{4,}$/.test(w)) continue;
    const sound = soundOf(w);
    if (!bySound.has(sound)) bySound.set(sound, []);
    bySound.get(sound).push(w);
  }
  return { answers, phrases, exact, posts, weight, bySound, byLength, sorted: [...posts.keys()].sort() };
}

// Words that start with what is typed so far, for the last word of the box.
function startingWith(sorted, start) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < start) low = mid + 1; else high = mid;
  }
  const found = [];
  while (low < sorted.length && sorted[low].startsWith(start) && found.length < 40) found.push(sorted[low++]);
  return found;
}

// The known words for one typed word, with how sure we are (1 = the same word).
function known(index, word, typing) {
  const hits = new Map();
  if (index.posts.has(word)) hits.set(word, 1);
  if (typing && word.length >= 2) {
    for (const w of startingWith(index.sorted, word)) if (!hits.has(w)) hits.set(w, w.length - word.length <= 3 ? 0.9 : 0.75);
  }
  if (hits.size === 0 && /^[a-z]{4,}$/.test(word)) for (const w of index.bySound.get(soundOf(word)) ?? []) hits.set(w, 0.85);
  if (hits.size === 0 && word.length >= 5) {
    for (const length of [word.length - 1, word.length, word.length + 1]) {
      for (const w of index.byLength.get(length) ?? []) if (w.length >= 4 && w[0] === word[0] && oneLetterOff(word, w)) hits.set(w, 0.8);
    }
  }
  return hits;
}

// How much of a question must be known, so that the weather, a poem or cricket find nothing.
const LIMITS = {
  strange: 1.5, // what a word weighs that no answer knows ("paneer"); a number weighs less
  number: 0.3,
  known: 0.6, // this part of the question is in the answer's own words
  score: 0.5,
  oneWord: 0.85, // only one known word next to strange ones: nearly everything must fit
  someKnown: 0.35, // two known words or more, and not more strange ones than known ones
  someScore: 0.25,
};

// Adds up, word by word, what each phrase and each answer knows of the question.
function collect(index, words, typing) {
  const phrases = new Map(); // phrase -> { typed, own, count }
  const answers = new Map(); // answer -> weight of all typed words it knows in any phrase
  let total = 0;
  let strange = 0;
  words.forEach((word, n) => {
    const hits = known(index, word, typing && n === words.length - 1);
    if (hits.size === 0) {
      total += /^\d+$/.test(word) ? LIMITS.number : LIMITS.strange;
      strange += 1;
      return;
    }
    const full = Math.max(...[...hits.keys()].map(index.weight));
    total += full;
    const inPhrase = new Map();
    const inAnswer = new Map();
    for (const [w, sure] of hits) {
      const typed = full * sure;
      for (const p of index.posts.get(w)) {
        if ((inPhrase.get(p)?.typed ?? 0) < typed) inPhrase.set(p, { typed, own: index.weight(w) });
        const a = index.phrases[p].answer;
        if ((inAnswer.get(a) ?? 0) < typed) inAnswer.set(a, typed);
      }
    }
    for (const [p, { typed, own }] of inPhrase) {
      const sum = phrases.get(p) ?? { typed: 0, own: 0, count: 0 };
      phrases.set(p, { typed: sum.typed + typed, own: sum.own + own, count: sum.count + 1 });
    }
    for (const [a, typed] of inAnswer) answers.set(a, (answers.get(a) ?? 0) + typed);
  });
  return { phrases, answers, total, strange };
}

// The best phrase of each answer.
function bestPhrases(index, { phrases, total }) {
  const best = new Map();
  for (const [p, { typed, own, count }] of phrases) {
    const phrase = index.phrases[p];
    const asked = typed / total;
    const score = asked * (0.62 + 0.38 * Math.min(1, own / phrase.total));
    if ((best.get(phrase.answer)?.score ?? 0) < score) best.set(phrase.answer, { score, asked, count });
  }
  return best;
}

function fits({ asked, count }, all, score, strange) {
  if (Math.max(asked, all * 0.9) >= LIMITS.known && score >= LIMITS.score && (strange === 0 || count > 1 || asked >= LIMITS.oneWord)) return true;
  return count > 1 && strange <= count && asked >= LIMITS.someKnown && score >= LIMITS.someScore;
}

// Is this, word for word, a question that an answer knows? Then nobody has to think about it.
export const isKnown = (index, text) => index.exact.has(wholeOf(text));

// The best answers, best first. may(answer): is this answer for this person; bonus(answer): a little extra for the page they are on.
// loose: also what fits badly, for the AI helper that chooses between them.
export function search(index, text, options = {}) {
  const found = byMeaning(index, text, options);
  return options.loose || isKnown(index, text) ? found : withTyped(index, text, found, options);
}
function byMeaning(index, text, { may = () => true, bonus = () => 0, limit = 5, loose = false }) {
  const words = wordsOf(text);
  const same = index.exact.get(wholeOf(text)) ?? new Set();
  if (words.length === 0) return [...same].map((n) => index.answers[n]).filter(may).slice(0, limit);
  const found = collect(index, words, !/\s$/.test(text));
  const list = [];
  for (const [n, best] of bestPhrases(index, found)) {
    const all = found.answers.get(n) / found.total;
    const score = 0.65 * best.score + 0.35 * all * all;
    const answer = index.answers[n];
    if ((loose || fits(best, all, score, found.strange)) && may(answer)) list.push({ answer, score: score + bonus(answer) + (same.has(n) ? 0.2 : 0), n });
  }
  list.sort((a, b) => b.score - a.score || a.n - b.n);
  return list.slice(0, limit).map((x) => x.answer);
}
