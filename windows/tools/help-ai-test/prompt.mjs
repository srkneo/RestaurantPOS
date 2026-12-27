// The same text as HelpAiRules.Prompt and HelpAiRules.Grammar of the server; help-ai-sample.json holds both sides to it.
export const promptOf = (text, choices) =>
  `Answers:\n${choices.map((c) => `${c.id}: ${c.title}\n`).join('')}none: no answer fits, or the question is not about the software\n\nQuestion: ${text}`;
export const grammarOf = (choices) => `root ::= ${[...choices.map((c) => c.id), 'none'].map((id) => `"${id}"`).join(' | ')}`;
