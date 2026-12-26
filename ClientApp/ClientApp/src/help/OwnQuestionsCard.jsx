import React, { useEffect, useState } from 'react';
import { loadAbout, versionText } from '../about/about';
import { useT } from '../i18n/I18nContext';
import { supportLink } from './helpMessage';

// HELP1c, shop PC (Admin > Licence): the questions of this shop that Help could not answer stay on this PC. The owner can send
// them to the support line, which then can add the answers. Nothing is shown while there is no such question.
const MOST = 15;

export default function OwnQuestionsCard() {
  const t = useT();
  const [questions, setQuestions] = useState([]);
  const [about, setAbout] = useState(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/help/questions').then((res) => (res.ok ? res.json() : [])).then((list) => { if (alive && Array.isArray(list)) setQuestions(list); }, () => {});
    loadAbout().then((data) => { if (alive) setAbout(data); });
    return () => { alive = false; };
  }, []);
  if (questions.length === 0) return null;
  const text = [t('helpAnswers.ownText', { version: versionText(about?.version) }), ...questions.slice(0, MOST).map((q) => `- ${q.text}`)].join('\n');
  const link = about ? supportLink(about.whatsApp, text) : null;
  return (
    <section className="pos-card" aria-labelledby="own-questions">
      <h2 id="own-questions" className="h5">{t('helpAnswers.title')}</h2>
      <p className="pos-hint">{t('helpAnswers.ownIntro')}</p>
      <ul>{questions.slice(0, MOST).map((q) => <li key={q.text}>{q.text}</li>)}</ul>
      {link && <a className="btn btn-primary" href={link} target="_blank" rel="noopener noreferrer">{t('helpAnswers.ownSend')}</a>}
    </section>
  );
}
