import { cleanQuestion } from './helpMessage';

// HELP1c: a question that found nothing, or whose answer did not help, is kept on the server (the shop PC keeps its own), so that
// it can be answered later: only the text without names and long numbers, the language, the page and the version.
// Without internet it waits on this device, at most 20 questions.
const WAITING = 'pos-help-unsent';
const MOST = 20;

const read = () => {
  try {
    const kept = JSON.parse(localStorage.getItem(WAITING) ?? '[]');
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
};
const write = (questions) => {
  try {
    if (questions.length > 0) localStorage.setItem(WAITING, JSON.stringify(questions.slice(-MOST)));
    else localStorage.removeItem(WAITING);
  } catch { /* a full or blocked browser store: the question is lost, Help goes on */ }
};

async function send(question) {
  const res = await fetch('/api/help/questions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(question) });
  if (res.status >= 500 || res.status === 429) throw new Error(String(res.status));
}

export async function keepQuestion({ text, language, page, answerId = null }) {
  const question = { text: cleanQuestion(text), language, page, answerId };
  if (question.text.length < 2) return;
  try {
    await send(question);
  } catch {
    write([...read(), question]);
  }
}

export async function sendWaiting() {
  const waiting = read();
  while (waiting.length > 0) {
    try {
      await send(waiting[0]);
    } catch {
      return;
    }
    waiting.shift();
    write(waiting);
  }
}
