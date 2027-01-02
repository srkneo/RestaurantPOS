// HELP5: "I found a problem", "bill print is too small, please repair": the person does not ask, but wants to tell us something.
// Help then offers to send exactly these words. A question ("how do I report a problem?") and an ordinary wish stay what they are.
export const KINDS = ['problem', 'idea', 'other'];
export const SHORTEST = 5;
export const LONGEST = 1000;

const QUESTION = /[?？]|^\s*(?:how|why|what|where|when|who|which|can|could|is|are|does|do|did|will|should|kem|kevi|kevu|kyare|kya|kaise|kyun|kyon|kaun|kone)\b|^\s*(?:કેવી|કેમ|શું|ક્યાં|ક્યારે|કોણ|कैसे|क्यों|क्या|कहाँ|कब|कौन)(?=\s|$)/iu;
const NOUN = {
  problem: 'problem|bug|error|mistake|issue|fault|complaint',
  idea: 'idea|suggestion|proposal',
};
const words = (list) => `(?<![\\p{L}\\p{M}])(?:${list})(?![\\p{L}\\p{M}])`;
// low: it may just as well be a question ("printer problem hai"), so the ready answers come first.
const rule = (kind, text, low = false) => ({ kind, low, at: new RegExp(text, 'iu') });
const IS = 'chhe|chhey|che|hai|aave chhe|aave che|aa raha hai|aa rahi hai|mali|malyo|mila|mili';
const RULES = [
  ...Object.entries(NOUN).flatMap(([kind, nouns]) => [
    rule(kind, `\\b(?:i|we)(?:'ve| have| want to| would like to| wish to)?(?: also)? (?:found|find|have|got|see|saw|report|send|give|tell(?: you)?(?: about)?)(?: you)? (?:a|an|one|some|another|my|this)(?: \\w+)? (?:${nouns})s?\\b`),
    rule(kind, `^\\s*(?:(?:here is|here's) (?:a|an|one|another|my)|report (?:a|an|this)|send (?:a|an|my)|new)(?: \\w+)? (?:${nouns})\\b`),
    rule(kind, `^\\s*(?:there is|there's) (?:a|an|one|another)(?: \\w+)? (?:${nouns})\\b`, true),
  ]),
  rule('other', '^\\s*(?:i want to |we want to |please )?(?:send|give|write) (?:you )?(?:a |my |some )?feedback\\b'),
  rule('idea', '\\b(?:please|pls|plz|kindly) (?:add|bring|build|include)\\b.*\\b(?:option|button|report|feature|page|screen|column|language|setting)s?\\b|\\bit would be (?:good|nice|great|better|helpful) (?:if|to)\\b|\\bi wish (?:the|this|it)\\b'),
  rule('problem', '\\b(?:please|pls|plz|kindly) (?:\\w+ )?(?:repair|fix|solve|correct (?:this|it|the software|the pos)|look into)\\b'),
  // Gujarati, Hindi, and both in English letters.
  rule('idea', `${words('આઇડિયા|આઈડિયા|સૂચન|आइडिया|सुझाव')}.{0,12}${words('છે|है|આપવું|આપવો|देना')}`),
  rule('problem', `${words('તકલીફ|સમસ્યા|પ્રોબ્લેમ|ખામી|ભૂલ|समस्या|दिक्कत|दिक़्क़त|परेशानी|प्रॉब्लम|प्रोब्लेम|खराबी|ख़राबी|गलती|ग़लती')}.{0,12}${words('છે|મળી|આવે છે|है|मिली|आ रही है|आती है')}`, true),
  rule('problem', `${words('કૃપા કરીને|મહેરબાની કરીને|પ્લીઝ|कृपया|प्लीज़|प्लीज')}.*${words('સુધારો|સુધારી આપો|સુધારશો|રિપેર કરો|ઠીક કરો|ठीक करें|ठीक करो|ठीक कीजिए|सुधारें|सुधारो|रिपेयर करें')}`),
  rule('idea', `\\b(?:idea|suggestion|sujhav|sujav|suchan)\\b.{0,8}\\b(?:${IS})\\b`),
  rule('problem', `\\b(?:taklif|takleef|samasya|problem|dikkat|pareshani|khami|galti|bhul)\\b.{0,8}\\b(?:${IS})\\b`, true),
  rule('problem', '\\b(?:please|pls|plz|krupa kari(?:ne)?|maherbani kari(?:ne)?|kripya)\\b.*\\b(?:sudharo|sudhari|theek|thik|repair)\\b'),
];

// { kind, text, low }: the words as they were typed. Null for everything else.
export function readFeedback(typed) {
  const text = String(typed ?? '').normalize('NFC').trim();
  if (text.length < SHORTEST || QUESTION.test(text)) return null;
  const hits = RULES.filter((r) => r.at.test(text));
  const hit = hits.find((r) => !r.low) ?? hits[0];
  return hit ? { kind: hit.kind, text, low: hit.low } : null;
}
