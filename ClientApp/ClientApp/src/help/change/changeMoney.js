import { AND, DO, MANY, RELATIVE, SET, setOf } from './changeWords';

// HELP4: reads a wish about money that was typed wrong: Cash instead of UPI, an expense, a khata payment, a supplier bill, cash in or
// out of the drawer. Everything else about money (a refund, the amount of a payment, the total of a bill) is never offered.
const QUESTION = setOf('how why who whose whom which what when where whether is are did does do can cant cannot could should has have kaise kevi kevu kem kyu kyun kyon kone kon kona kaun kisne kya kab kyare shu shun su '
  + 'shaku shakto shakti shakay sakta sakte sakti કેવી કેવું કેમ કોણે કોણ શું ક્યારે શકું શકાય कैसे क्यों किसने कौन क्या कब सकता सकते सकती');
const NEVER = setOf('refund gst tax password staff discount pin working dont subscription plan');
const UPI = setOf('upi gpay googlepay phonepe paytm bhim યુપીઆઈ યુપીઆઇ यूपीआई यूपीआइ');
// "Not cash": the word stands before it. "Cash nahi", "cash ni jagyae": behind it.
const BEFORE = setOf('not instead rather');
const BEHIND = setOf('nahi nahin nai nathi jagyae jagya jagah badle નહીં નહિ નથી જગ્યાએ બદલે नहीं नही जगह बदले');
const FROM = setOf('to into se thi mathi maathi માંથી થી से');
const FIX = setOf('correct fix sudharo sudhar sudhari sudharvo sudharvu સુધારો સુધારવો સુધારી सुधारो सुधारें सुधार सुधारना');
const NEW = setOf('add enter write new navo nava navu naya nayi note record book spent umero ઉમેરો નવો લખો जोड़ो नया लिखो');
const BUYING = setOf('purchase kharidi kharid ખરીદી ખરીદ खरीदी ख़रीदी खरीद ख़रीद vendor');
const WAS = setOf('was tha hatu hato hati હતું હતો હતી था थी थे');
const DRAWER = setOf('drawer galle galla ગલ્લામાં ગલ્લામાંથી ગલ્લે गल्ले गल्ला');
const BACK = setOf('back pachhu pachu pacho pachho wapas vapas waapas પાછું પાછો वापस');
const [PUT, TAKE] = [setOf('put add deposit muko mukvu mukva nakho nakhvu dalo daalo dala jama મૂકો મુકો નાખો ઉમેરો જમા डालो डालें जमा'), setOf('take out withdraw kadho kadhi kadhva kadhvu nikalo nikal nikala કાઢો કાઢ્યા કાઢી निकालो निकाले निकालें')];
const FOR = /\s(?:for)\s+(.+)$/i;
const FOR_BEHIND = /(.+?)\s(?:mate|maate|ke liye|માટે|के लिए)(?=\s|$)/i;
// The words of a shop for the categories of the expenses, as the server keeps them.
const CATEGORY = Object.entries({
  Milk: 'milk doodh dudh દૂધ दूध', Vegetables: 'vegetable vegetables sabji sabzi shaak shakbhaji શાક શાકભાજી सब्जी सब्ज़ी', Groceries: 'grocery groceries kariyana kirana કરિયાણું કરિયાણા किराना', Gas: 'gas ગેસ गैस',
  Salary: 'salary pagar pagaar tankha vetan પગાર वेतन तनख्वाह', Rent: 'rent bhadu bhada kiraya ભાડું ભાડા किराया', Electricity: 'electricity light lightbill vijli bijli વીજળી લાઇટ बिजली', Repairs: 'repair repairs repairing રિપેર रिपेयर मरम्मत',
}).map(([category, list]) => [category, setOf(list)]);
const SUPPLIER_NO = /(?:bill|invoice|બિલ|बिल)\s*(?:no\.?|num(?:ber)?|nambar|નંબર|नंबर|#)?\s*([\p{L}\d/-]*\d[\p{L}\d/-]*)|(\S*\d\S*)\s+(?:number\s+)?(?:nu\s+|no\s+|ka\s+|નું\s+|का\s+)?(?:supplier|purchase|kharidi|ખરીદી|खरीदी)/iu;

const has = (tokens, set) => tokens.some((t) => set.has(t.raw));
const is = (tokens, ...list) => tokens.some((t) => list.includes(t.word));
const isNumber = (t) => t.word === '#';
const isBill = (t) => t.word === 'bill' || t.raw === 'invoice';
const isExpense = (t) => t.word === 'expense';
const off = (t) => t.word === 'cancel' || t.word === 'remove';
const link = (t) => t.word === 'number' || ['no', 'num', 'nambar', 'nu', 'ni', 'na', 'of', 'the', 'નંબર', 'नंबर'].includes(t.raw);

// "UPI not cash", "cash nahi upi", "from 500 to 50": which of the two is right. Null when that is not plain.
function rightOf(tokens, [a, b]) {
  const between = tokens.slice(a.at + 1, b.at);
  if (has(between, BEFORE)) return [a, b];
  if (has(tokens.slice(b.at + 1, b.at + 3), BEHIND) && !has(between, BEHIND)) return [a, b];
  return has(between, BEHIND) || has(between, FROM) || has(tokens.slice(0, a.at), BEFORE) ? [b, a] : null;
}

const wish = (tokens) => is(tokens, 'change', 'make') || has(tokens, SET) || has(tokens, FIX);

// "Bill 120 was UPI, not cash."
function pay(tokens) {
  const bill = tokens.some(isBill);
  if ((!bill && !is(tokens, 'pay', 'paid')) || tokens.some((t) => t.raw === 'pay' || off(t)) || has(tokens, NEW)) return null;
  const sides = tokens.map((t, at) => ({ at, to: UPI.has(t.raw) ? 'upi' : t.word === 'cash' ? 'cash' : null })).filter((s) => s.to);
  let to;
  if (sides.length === 2 && sides[0].to !== sides[1].to) to = rightOf(tokens, sides)?.[0].to;
  else if (sides.length === 1 && (wish(tokens) || DO.has(tokens[sides[0].at + 1]?.raw))) to = sides[0].to;
  if (!to) return null;
  const numbers = tokens.map((t, at) => ({ t, at })).filter(({ t }) => isNumber(t));
  if (numbers.length === 0) return { kind: 'pay-method', to, open: true };
  const near = (list) => isBill(list.find((t) => !link(t)) ?? {});
  const [{ t, at }] = numbers;
  if (numbers.length > 1 || !Number.isInteger(t.value) || t.value <= 0 || !(near(tokens.slice(0, at).reverse()) || near(tokens.slice(at + 1)))) return null;
  return { kind: 'pay-method', number: String(t.value), to };
}

const categoryOf = (name) => name.split(' ').map((word) => CATEGORY.find(([, list]) => list.has(word))?.[0] ?? word).join(' ');

// "Milk expense was 50, not 500", "delete the gas expense".
function expense(tokens, nameOf) {
  if (!tokens.some(isExpense) || has(tokens, NEW) || has(tokens, RELATIVE)) return null;
  const numbers = tokens.map((t, at) => ({ at, value: t.value })).filter((n) => n.value !== undefined);
  const rest = nameOf(tokens, isExpense, off, (t) => t.word === 'wrong' || t.word === 'money' || t.raw === 'today' || [WAS, FIX, BEFORE, BEHIND, FROM].some((set) => set.has(t.raw)));
  if (rest === null) return null;
  const what = { ...(rest && { name: categoryOf(rest) }) };
  const [first] = numbers;
  if (tokens.some(off)) return numbers.length > 1 || has(tokens, BEFORE) || has(tokens, BEHIND) ? null : { kind: 'expense-remove', ...what, ...(first && { was: first.value }), open: !rest && !first };
  if (numbers.length === 2) {
    const [right, wrong] = rightOf(tokens, numbers) ?? [];
    return right ? { kind: 'expense', ...what, value: right.value, was: wrong.value } : null;
  }
  const wrong = is(tokens, 'wrong');
  if (numbers.length > 2 || !(wish(tokens) || wrong || (rest && first && DO.has(tokens[first.at + 1]?.raw)))) return null;
  if (!first) return { kind: 'expense', ...what, missing: 'value' };
  // "The expense of 500 is wrong": that is how it stands now.
  if (tokens[first.at - 1]?.raw === 'of' || (wrong && tokens[first.at - 1]?.raw !== 'to')) return { kind: 'expense', ...what, was: first.value, missing: 'value' };
  return { kind: 'expense', ...what, value: first.value, open: !rest };
}

// "Take back the khata payment of Ramesh."
function khata(tokens, nameOf) {
  const [isKhata, isPay] = [(t) => t.word === 'khata' || t.word === 'udhar', (t) => ['pay', 'paid', 'money'].includes(t.word) || PUT.has(t.raw)];
  if (!tokens.some(isKhata) || !tokens.some(isPay) || !(tokens.some(off) || has(tokens, BACK) || is(tokens, 'wrong')) || has(tokens, BEFORE)) return null;
  const numbers = tokens.filter(isNumber);
  const name = nameOf(tokens, isKhata, isPay, off, (t) => BACK.has(t.raw) || ['wrong', 'customer', 'return'].includes(t.word) || ['take', 'lo', 'lai', 'લો', 'લઈ', 'लो', 'ले'].includes(t.raw));
  if (name === null || numbers.length > 1) return null;
  return { kind: 'khata-takeback', ...(name && { name }), ...(numbers[0] && { was: numbers[0].value }), open: !name && numbers.length === 0 };
}

// "Cancel supplier bill ST-7", "delete the purchase bill of Shree Traders".
function supplier(typed, read, nameOf) {
  const all = read(typed);
  if (!all.some(isBill) || !(is(all, 'supplier') || has(all, BUYING)) || !all.some(off) || has(all, BEFORE) || has(all, BEHIND)) return null;
  const at = typed.match(SUPPLIER_NO);
  const number = at?.[1] ?? at?.[2];
  const tokens = number ? read(typed.replace(number, ' ')) : all;
  const name = nameOf(tokens, isBill, off, (t) => t.word === 'supplier' || BUYING.has(t.raw));
  if (name === null || tokens.some(isNumber)) return null;
  return { kind: 'purchase-cancel', ...(number && { number }), ...(name && { name }), open: !name && !number };
}

// "Take 200 out of the drawer for milk", "cash in 500".
function drawer(typed, read, nameOf) {
  const said = typed.match(FOR);
  const behind = !said && typed.match(FOR_BEHIND);
  // "... for milk from the drawer": the end belongs to the sentence, not to the reason.
  const end = said ? said[1].match(/\s(?:from|out of|in|into)\s+(?:the\s+)?(?:cash\s+)?drawer.*$/i)?.[0] ?? '' : '';
  const tokens = read(said ? typed.slice(0, said.index) + end : typed);
  const isDrawer = (t) => t.word === 'drawer' || DRAWER.has(t.raw);
  // "Cash in 500", but not "cash in drawer".
  const phrase = (raw) => tokens.some((t, n) => t.word === 'cash' && tokens[n + 1]?.raw === raw && !(tokens[n + 2] && (isDrawer(tokens[n + 2]) || tokens[n + 2].raw === 'the')));
  if (!(tokens.some(isDrawer) || phrase('in') || phrase('out')) || tokens.some(isBill) || is(tokens, 'expense', 'khata', 'open', 'count') || has(tokens, AND) || has(tokens, BEFORE) || has(tokens, BEHIND)) return null;
  const [putIn, takeOut] = [has(tokens, PUT) || phrase('in'), has(tokens, TAKE)];
  const numbers = tokens.filter(isNumber);
  if (putIn === takeOut || numbers.length > 1) return null;
  const reason = said ? said[1].slice(0, said[1].length - end.length) : behind ? nameOf(read(behind[1]), isDrawer, (t) => t.word === 'cash') : '';
  return { kind: putIn ? 'cash-in' : 'cash-out', ...(numbers[0] ? { value: numbers[0].value } : { missing: 'value' }), ...(reason?.trim() && { reason: reason.trim().slice(0, 100) }) };
}

export function readMoney(text, read, nameOf) {
  const typed = text.replace(/\bgoogle pay\b|\bphone pe\b/gi, 'upi');
  const tokens = read(typed);
  if (tokens.length < 2 || tokens.length > 16 || has(tokens, QUESTION) || has(tokens, NEVER) || has(tokens, MANY) || tokens[0].raw === 'was') return null;
  // Two things at once: one at a time.
  const hit = has(tokens, AND) ? null : pay(tokens) ?? khata(tokens, nameOf) ?? supplier(typed, read, nameOf) ?? expense(tokens, nameOf);
  return hit ?? drawer(typed, read, nameOf);
}
