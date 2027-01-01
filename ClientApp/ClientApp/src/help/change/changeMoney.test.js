import { describe, expect, it } from 'vitest';
import { mayChange, readChange } from './changeParse';

const said = (text) => {
  const hit = readChange(text);
  if (hit) delete hit.first;
  return hit;
};

// Money that was typed wrong goes through the corrections of the app.
describe('HELP4 money that somebody wants to put right', () => {
  it.each([
    ['bill 120 was UPI not cash', { kind: 'pay-method', number: '120', to: 'upi' }],
    ['bill 120 paid by cash instead of upi', { kind: 'pay-method', number: '120', to: 'cash' }],
    ['bill no. 120 was not cash but google pay', { kind: 'pay-method', number: '120', to: 'upi' }],
    ['change payment of bill 120 from cash to upi', { kind: 'pay-method', number: '120', to: 'upi' }],
    ['change bill 120 to cash', { kind: 'pay-method', number: '120', to: 'cash' }],
    ['bill 120 cash nahi upi tha', { kind: 'pay-method', number: '120', to: 'upi' }],
    ['120 number nu bill upi hatu cash nahi', { kind: 'pay-method', number: '120', to: 'upi' }],
    ['bill 120 cash ni jagyae upi karo', { kind: 'pay-method', number: '120', to: 'upi' }],
    ['bill 120 upi karo', { kind: 'pay-method', number: '120', to: 'upi' }],
    ['બિલ ૧૨૦ રોકડા નહીં યુપીઆઈ હતું', { kind: 'pay-method', number: '120', to: 'upi' }],
    ['बिल 120 नकद नहीं यूपीआई था', { kind: 'pay-method', number: '120', to: 'upi' }],
    ['change payment to upi', { kind: 'pay-method', to: 'upi' }],
    ['milk expense was 50 not 500', { kind: 'expense', name: 'Milk', value: 50, was: 500 }],
    ['change the milk expense to 50', { kind: 'expense', name: 'Milk', value: 50 }],
    ['correct the expense of 500 to 50', { kind: 'expense', value: 50, was: 500 }],
    ['doodh no kharcho 500 nahi 50', { kind: 'expense', name: 'Milk', value: 50, was: 500 }],
    ['દૂધનો ખર્ચ 50 કરો', { kind: 'expense', name: 'Milk', value: 50 }],
    ['दूध का खर्च 500 नहीं 50 था', { kind: 'expense', name: 'Milk', value: 50, was: 500 }],
    ['the expense of 500 is wrong', null],
    ['expense of 500 wrong', { kind: 'expense', was: 500, missing: 'value' }],
    ['change the gas expense', { kind: 'expense', name: 'Gas', missing: 'value' }],
    ['delete the gas expense', { kind: 'expense-remove', name: 'Gas' }],
    ['remove expense of 500', { kind: 'expense-remove', was: 500 }],
    ['gas no kharcho kadhi nakho', { kind: 'expense-remove', name: 'Gas' }],
    ['ગેસનો ખર્ચ કાઢી નાખો', { kind: 'expense-remove', name: 'Gas' }],
    ['take back khata payment of Ramesh', { kind: 'khata-takeback', name: 'ramesh' }],
    ['remove khata payment of 150 from ramesh', { kind: 'khata-takeback', name: 'ramesh', was: 150 }],
    ['ramesh nu khata payment pachhu lo', { kind: 'khata-takeback', name: 'ramesh' }],
    ['रमेश का खाता भुगतान वापस लो', { kind: 'khata-takeback', name: 'रमेश' }],
    ['cancel supplier bill ST-7', { kind: 'purchase-cancel', number: 'ST-7' }],
    ['delete purchase bill of Shree Traders', { kind: 'purchase-cancel', name: 'shree traders' }],
    ['kharidi bill 120 radd karo', { kind: 'purchase-cancel', number: '120' }],
    ['ખરીદી બિલ 120 રદ કરો', { kind: 'purchase-cancel', number: '120' }],
    ['cancel supplier bill ST-7 because 10 not 100', { kind: 'purchase-cancel', number: 'ST-7', reason: '10 not 100' }],
    ['take 200 out of the drawer for milk', { kind: 'cash-out', value: 200, reason: 'milk' }],
    ['take 200 for tea and milk from the drawer', { kind: 'cash-out', value: 200, reason: 'tea and milk' }],
    ['put 500 in the drawer', { kind: 'cash-in', value: 500 }],
    ['cash in 500', { kind: 'cash-in', value: 500 }],
    ['cash out 200 for diesel', { kind: 'cash-out', value: 200, reason: 'diesel' }],
    ['galla mathi doodh mate 200 kadho', { kind: 'cash-out', value: 200, reason: 'doodh' }],
    ['ગલ્લામાં 500 મૂકો', { kind: 'cash-in', value: 500 }],
    ['गल्ले से 200 निकालो', { kind: 'cash-out', value: 200 }],
    ['put cash in the drawer', { kind: 'cash-in', missing: 'value' }],
  ])('%s', (text, wanted) => expect(said(text)).toEqual(wanted));

  // Not plain, a question, or never offered: a refund, the amount of a payment, many things at once.
  it.each([
    'how do I change cash to upi on bill 120', 'was bill 120 cash or upi', 'bill 120 cash or upi', 'bill 120 upi', 'pay bill 120 by upi', 'collect bill 120 by upi', 'upi payment not working', 'bill 120 500 cash 200 upi', 'why bill 120 upi not cash', 'cash to upi',
    'change all payments to upi', 'refund bill 120 by upi', 'change the payment of bill 120 to 500', 'change payment of 500 to upi', 'bill 120 card not cash', 'bill 120 paid in cash', 'cancel payment of bill 120 upi',
    'add expense 500 milk', 'expense 500 milk', 'new expense 500 for gas', 'how to delete expense', 'delete all expenses', 'expense of today', 'show expenses', 'expense report', 'increase expense by 50', 'do not delete the milk expense',
    'khata of ramesh', 'delete khata of ramesh', 'ramesh paid 500 khata', 'khata payment of ramesh', 'delete customer ramesh', 'change khata payment of ramesh to 500', 'delete supplier Shree', 'cancel bill 120 of ramesh', 'supplier bill 120', 'add supplier bill',
    'open drawer', 'drawer not opening', 'cash in drawer', 'how much cash in drawer', 'drawer', 'cash drawer 200 short', 'close shift', 'count the drawer', 'put 200 out of the drawer',
  ])('offers nothing for: %s', (text) => expect(readChange(text)).toBeNull());

  it('puts only a complete wish on top', () => {
    expect(['bill 120 was UPI not cash', 'delete the gas expense', 'cash in 500'].map((s) => readChange(s).first)).toEqual([true, true, true]);
    expect(['change payment to upi', 'change the gas expense', 'cancel supplier bill'].map((s) => readChange(s).first)).toEqual([false, false, false]);
  });

  it('offers it only to who may do it on the page', () => {
    const who = (roles, features) => ({ roles, keys: features, has: (key) => features.includes(key) });
    const [cafe, grocery] = [['tables'], ['retail']];
    const may = (text, roles, features) => mayChange(readChange(text), who(roles, features))?.kind ?? null;
    expect(['admin', 'manager', 'cashier', 'waiter'].map((r) => may('bill 120 was upi not cash', [r], cafe))).toEqual(['pay-method', 'pay-method', 'pay-method', null]);
    expect([may('delete the gas expense', ['cashier'], ['expenses']), may('delete the gas expense', ['admin'], cafe), may('delete the gas expense', ['waiter'], ['expenses'])]).toEqual(['expense-remove', null, null]);
    expect(['take back khata payment of Ramesh', 'cancel supplier bill 7', 'cash in 500'].map((s) => [may(s, ['manager'], grocery), may(s, ['cashier'], grocery), may(s, ['admin'], cafe)]))
      .toEqual([['khata-takeback', null, null], ['purchase-cancel', null, null], ['cash-in', 'cash-in', null]]);
  });
});
