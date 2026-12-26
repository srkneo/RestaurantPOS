import { versionText, whatsAppLink } from '../about/about';

// What goes to the support line: the question, the page and the version, nothing else. Long numbers (a guest's phone, a card)
// and mail addresses are taken out of the question, and it is cut at 200 letters.
export function cleanQuestion(text) {
  return String(text ?? '')
    .replace(/\S+@\S+/g, '')
    .replace(/\p{Nd}(?:[\s-]?\p{Nd}){5,}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

export const supportText = (t, { question, page, version }) => t('helpBox.message', { question: cleanQuestion(question), page, version: versionText(version) });

export function supportLink(number, text) {
  const link = whatsAppLink(number);
  return link ? `${link}?text=${encodeURIComponent(text)}` : null;
}
