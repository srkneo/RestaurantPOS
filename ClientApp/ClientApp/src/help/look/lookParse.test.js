import { describe, expect, it } from 'vitest';
import food from '../typed/food.json';
import general from '../typed/general.json';
import grocery from '../typed/grocery.json';
import { loadHelp } from '../helpData';
import { isKnown } from '../helpSearch';
import { lookPath, mayLook, numberIn, readLook } from './lookParse';

const NOW = new Date(2026, 11, 24, 18, 0);
const brief = (text) => {
  const ask = readLook(text, NOW);
  return ask && [ask.kind, ask.topic, ask.number ?? ask.phone ?? ask.table ?? ask.name, ask.day].filter(Boolean).join(' ');
};

// What people type, in three languages and in English letters.
const ASKED = `
why was order 45 not taken? = order why 45
order 45 = order state 45
Order no. 45 ready? = order state 45
who took order 12 = order who 12
token 45 kyu nahi liya = order why 45
order no 45 kem cancel thayo = order why 45
ઓર્ડર ૪૫ કેમ ન લેવાયો = order why 45
ऑर्डर 45 क्यों नहीं लिया = order why 45
kot 7 = order state 7
order 45 yesterday = order state 45 2026-12-23
order 12 of 23 dec = order state 12 2026-12-23
order 12 on 30/12 = order state 12 2025-12-30
is bill 120 paid? = bill paid 120
bill of 98250 12345 = bill state 9825012345
bill 9825012345 = bill state 9825012345
9825012345 nu bill = bill state 9825012345
find the bill of +91 9825012345 = bill state 9825012345
bill of mobile 2345 = bill state 2345
મોબાઇલ ૯૮૨૫૦૧૨૩૪૫ નું બિલ = bill state 9825012345
9825012345 का बिल = bill state 9825012345
bill #120 = bill state 120
bill 120 nu payment aavyu ke nahi = bill paid 120
૧૨૦ નંબરનું બિલ ચૂકવાયું? = bill paid 120
बिल 120 का भुगतान हुआ? = bill paid 120
bill 45 kal ka paid hua kya = bill paid 45 2026-12-23
bill INV/26-27/000120 paid? = bill paid INV/26-27/000120
who gave discount on bill 120 = bill discount 120
why was bill 88 voided = bill why 88
who gave this discount? = bill discount
discount kone aapyu = bill discount
यह छूट किसने दी = bill discount
is table 5 free = table state 5
who is on table A5 = table who a5
table 5 khali che = table state 5
ટેબલ 5 ખાલી છે = table state 5
which bills are on hold = held state
hold par kaya bill che = held state
which bills are not paid = unpaid paid
aaje kaya bill baki che = unpaid paid
unpaid bills = unpaid paid
is the bill paid = bill paid
which orders are still open = open state
who cancelled the order = order who
why was the order cancelled = order why
who deleted my order = order who
who removed the item = removed who
price of paneer tikka = item price paneer tikka
paneer tikka no bhav shu che = item price paneer tikka
samosa kitne ka hai = item price samosa
how much is masala chai = item price masala chai
પનીર ટિક્કાનો ભાવ શું છે = item price પનીર ટિક્કાનો
how much rice is left = item stock rice
chawal kitna bacha hai = item stock chawal
stock of sugar 1 kg = item stock sugar 1 kg
is paneer sold out = item state paneer`.trim().split('\n').map((l) => l.split(' = '));

// Questions about the software, about something else, or with a number that is no order and no bill.
const NOT = `
how do I hold a bill
why can't I cancel an order
order cancel kem nathi thato
print 2 copies of a bill
80 mm bill paper
send the bill to 98250 12345
order for 5 people
kitchen gets 2 tickets for one order
bill 5 rs extra
discount 10 percent
change price of samosa
chai mehngi karni hai
price label
what is the price of the software
low stock
stock take
how do I add stock
mark an item sold out
how much does meena ben owe me
how many tables can I add
how much time does setup take
aaje ketlo vakro thayo
आज कितनी बिक्री हुई?
weather today
who won the match
45
hello`.trim().split('\n');

describe('HELP3 what is looked up', () => {
  it.each(ASKED)('%s', (text, wanted) => expect(brief(text)).toBe(wanted));
  it.each(NOT)('not: %s', (text) => expect(brief(text)).toBeNull());

  it('puts a clear question on top, and a job to do below the answers', () => {
    ['why was order 45 not taken', 'is bill 120 paid', 'order 45', 'which bills are on hold', 'price of paneer tikka'].forEach((q) => expect(readLook(q, NOW).first).toBe(true));
    ['cancel order 45', 'how do I cancel order 45', 'print bill 120 again', 'move guests from table 4 to 7', 'first token 100'].forEach((q) => expect(readLook(q, NOW).first).toBe(false));
  });

  it('leaves the thousands of questions about the software to the ready answers', async () => {
    const help = await loadHelp();
    const all = [food, general, grocery].flatMap((f) => Object.values(f).flat());
    expect(all.length).toBeGreaterThan(300);
    const onTop = all.filter((q) => { const ask = readLook(q, NOW); return ask && (ask.over || (ask.first && !isKnown(help.index, q))); });
    // These ask for a name or a list, and get it from the shop's own data; the way to it stays in the list below.
    expect(onTop.filter((q) => !/^who|which|kaunsa|konsa|kaya|unpaid/i.test(q))).toEqual([]);
  });

  it('finds the one number that can be meant, for the AI helper', () => {
    expect(numberIn('guest of 45 says nobody came')).toBe('45');
    expect(numberIn('૪૫ નંબર વાળા')).toBe('45');
    ['2 of 45', '5 kg', 'call 9825012345', 'nothing'].forEach((q) => expect(numberIn(q)).toBeNull());
  });

  it('asks the server with nothing but what was read', () => {
    expect(lookPath(readLook('why was order 45 yesterday not taken, says Meena', NOW))).toBe('/api/help/look/order?topic=why&number=45&day=2026-12-23');
    expect(lookPath({ kind: 'item', topic: 'price', name: 'ચા & coffee' })).toBe('/api/help/look/item?topic=price&name=%E0%AA%9A%E0%AA%BE+%26+coffee');
  });
});

describe('HELP3 who may look', () => {
  const who = (roles, ...keys) => ({ roles, keys, has: (k) => keys.includes(k) });
  const may = (person) => ['order', 'bill', 'table', 'held', 'unpaid', 'removed'].filter((kind) => mayLook({ kind, topic: 'state' }, person));
  it('follows the pages', () => {
    expect(may(who(['admin'], 'tables', 'stock'))).toEqual(['order', 'bill', 'table', 'unpaid']);
    expect(may(who(['waiter'], 'tables', 'stock'))).toEqual(['order', 'table']);
    expect(may(who(['admin'], 'retail'))).toEqual(['bill', 'held', 'removed']);
    expect(may(who(['cashier'], 'retail'))).toEqual(['bill', 'held']);
    const guest = (person) => mayLook({ kind: 'bill', topic: 'state', phone: '9825012345' }, person);
    expect([guest(who(['cashier'], 'tables')), guest(who(['waiter'], 'tables')), guest(who(['admin'], 'retail'))]).toEqual([true, false, false]);
    const stock = (person) => mayLook({ kind: 'item', topic: 'stock' }, person);
    expect([stock(who(['waiter'], 'stock')), stock(who(['kitchen'], 'stock')), stock(who(['cashier'], 'retail')), stock(who(['admin'], 'tables'))]).toEqual([false, true, true, false]);
  });
});
