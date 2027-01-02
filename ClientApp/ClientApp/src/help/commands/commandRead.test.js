import { describe, expect, it } from 'vitest';
import { readChange } from '../change/changeParse';
import { readLook } from '../look/lookParse';
import { COMMANDS, HINTS } from './commandTable';
import { askOf, commandsFor, mayCommand, readCommand, startOf } from './commandRead';

// HELP5: the table is right line by line, a command never offers more than the person may do, and an ordinary question stays one.
const RESTAURANT = 'tables kitchen-screen stock expenses shifts'.split(' ');
const GROCERY = ['retail', 'shifts', 'expenses'];
const who = (role, keys = RESTAURANT) => ({ roles: [role], keys, has: (k) => !k || keys === null || keys.includes(k) });
const ids = (list) => list.map((c) => c.id);
const [owner, shop] = [who('admin'), who('admin', GROCERY)];
const both = who('admin', [...RESTAURANT, 'retail']);

// What stands in the hint, typed behind the command: every line of the table has to understand it.
const TYPED = {
  order: ['45', 'table 5'], orderNumber: ['45'], move: ['table 5 to 7', '45 to 7'], quantity: ['45 tea 3', '45 ચા 3'], table: ['5'], bill: ['120', '98250 12345'], billNumber: ['120'],
  payment: ['120 upi not cash', '120 upi', '120 cash'], held: ['blue bag'], name: ['paneer tikka', 'પનીર ટિક્કા', 'पनीर टिक्का'], dish: ['paneer tikka', 'पनीर टिक्का'], newPrice: ['paneer 220', 'પનીર 220', 'पनीर 220'],
  newStock: ['sugar 40', 'ખાંડ 40', 'चीनी 40'], expense: ['milk 50 not 500'], expenseName: ['gas', 'ગેસ', 'गैस'], customer: ['Ramesh', 'રમેશ', 'रमेश'], supplierBill: ['ST-7'], cashIn: ['500 for change'], cashOut: ['200 for milk'],
  feedback: ['the new screen is good'], problem: ['bill print is too small'], idea: ['a dark screen'],
};

describe('HELP5 the table of commands', () => {
  it('has a name in three languages and a hint that exists, and no name twice', () => {
    COMMANDS.forEach((c) => {
      expect(`${c.id}: ${c.en} ${c.gu} ${c.hi}`).toMatch(/^[a-z-]+: [a-z ]+ [\u0A80-\u0AFF ]+ [\u0900-\u097F ]+$/);
      expect(c.say.includes('{}'), c.id).toBe(Boolean(c.hint));
      if (c.hint) expect(Object.keys(HINTS[c.hint] ?? {}), c.id).toEqual(['en', 'gu', 'hi']);
    });
    expect(new Set(ids(COMMANDS)).size).toBe(COMMANDS.length);
    ['en', 'gu', 'hi'].forEach((l) => expect(new Set(COMMANDS.map((c) => c[l])).size).toBe(COMMANDS.length));
    const also = COMMANDS.flatMap((c) => [c.en, c.gu, c.hi, ...c.also.split('; ')]);
    expect(also.filter((name, n) => also.indexOf(name) !== n)).toEqual([]);
  });

  it('understands what its own hint asks for, in every language', () => {
    const lost = COMMANDS.flatMap((command) => (command.hint ? TYPED[command.hint] : ['']).filter((rest) => !askOf({ command, rest }, both)).map((rest) => `${command.id}: ${rest}`));
    expect(lost).toEqual([]);
    ['en', 'gu', 'hi'].forEach((lang) => COMMANDS.forEach((command) => expect(readCommand(`${startOf(command, lang)}45`, both)).toEqual({ command, rest: '45' })));
  });

  it('has a command for each change and each look-up', () => {
    const does = COMMANDS.map((c) => c.does.split(':').slice(0, 2).join(':'));
    ['order-cancel', 'order-move', 'order-quantity', 'price', 'soldout', 'available', 'remove', 'stock', 'held-remove', 'pay-method', 'expense', 'expense-remove', 'khata-takeback', 'purchase-cancel', 'cash-in', 'cash-out']
      .forEach((kind) => expect(does).toContain(`change:${kind}`));
    ['order', 'table', 'bill', 'item', 'open', 'unpaid', 'held', 'removed'].forEach((kind) => expect(does).toContain(`look:${kind}`));
    expect(does).toContain('list');
  });

  it('reads the words behind the command exactly, also signs that mean something elsewhere', () => {
    expect(readCommand('cancel order:   45 because $& guest left ', owner)).toEqual({ command: COMMANDS.find((c) => c.id === 'cancel-order'), rest: '45 because $& guest left' });
    expect(askOf(readCommand('cancel order: 45 because guest left', owner), owner)).toEqual({ change: { ask: { kind: 'order-cancel', number: '45', reason: 'guest left', first: true } } });
    expect(askOf(readCommand('/cancel order 45', owner), owner).change.ask.number).toBe('45');
    expect(askOf(readCommand('/ORDER 45', owner), owner).look).toMatchObject({ kind: 'order', number: '45' });
    expect(askOf(readCommand('/ભાવ બદલો પનીર 220', owner), owner).change.ask).toMatchObject({ kind: 'price', name: 'પનીર', value: 220 });
    expect(askOf(readCommand('/bhav badlo paneer 220', owner), owner).change.ask).toMatchObject({ kind: 'price', value: 220 });
  });
});

describe('HELP5 which commands are offered', () => {
  it('"/" shows all that this person may use, and letters behind it less', () => {
    expect(commandsFor('/', both)).toHaveLength(COMMANDS.length);
    expect(ids(commandsFor('/can', owner))[0]).toBe('cancel-order');
    expect(ids(commandsFor('/price', owner))).toEqual(expect.arrayContaining(['price', 'change-price']));
    expect(ids(commandsFor('/ભાવ', owner))).toEqual(expect.arrayContaining(['price', 'change-price']));
    expect(ids(commandsFor('/कीमत', owner))).toEqual(expect.arrayContaining(['price', 'change-price']));
    expect(ids(commandsFor('/order rad', owner))).toEqual(['cancel-order']);
    expect(commandsFor('/xyz', owner)).toEqual([]);
  });

  it('without "/" only the first letters of a name count, at most four', () => {
    expect(ids(commandsFor('canc', owner))).toEqual(['cancel-order', 'why-cancelled']);
    expect(ids(commandsFor('bhav', owner))).toEqual(['price', 'change-price']);
    expect(ids(commandsFor('ઓર્ડર રદ', owner))).toEqual(['cancel-order']);
    ['', ' ', 'c', 'order 45', 'cancel order 45', 'how do i cancel', 'price of tea', 'add staff', 'gst'].forEach((text) => expect(commandsFor(text, owner), text).toEqual([]));
    expect(commandsFor('or', both).length).toBeLessThanOrEqual(4);
  });

  it('no command for a role or a shop that may not use it', () => {
    const waiter = ids(commandsFor('/', who('waiter')));
    expect(waiter).toEqual(expect.arrayContaining(['order', 'move-order', 'table', 'price', 'undo']));
    ['cancel-order', 'bill', 'unpaid-bills', 'change-price', 'sold-out', 'pay-method', 'expense', 'cash-in', 'khata', 'set-stock'].forEach((id) => expect(waiter).not.toContain(id));
    const kitchen = ids(commandsFor('/', who('kitchen')));
    expect(kitchen).toContain('order');
    expect(kitchen.filter((id) => COMMANDS.find((c) => c.id === id).does.startsWith('change') || id === 'undo')).toEqual([]);
    ['change-price', 'sold-out', 'available', 'take-off', 'khata', 'supplier-bill', 'set-stock', 'removed'].forEach((id) => {
      expect(ids(commandsFor('/', who('cashier'))), id).not.toContain(id);
      expect(ids(commandsFor('/', who('cashier', GROCERY))), id).not.toContain(id);
    });
    // The accountant of a later release may only tell us something; the platform login is ourselves.
    expect(ids(commandsFor('/', who('accountant', null)))).toEqual(['feedback', 'problem', 'idea']);
    expect(commandsFor('/', who('platform', null))).toEqual([]);
    expect(commandsFor('/', { ...who('admin'), roles: [] })).toEqual([]);
  });

  it('no table or kitchen command in a grocery shop, and no drawer or khata command in a restaurant', () => {
    ['order', 'cancel-order', 'move-order', 'dish-quantity', 'table', 'open-orders', 'sold-out'].forEach((id) => expect(ids(commandsFor('/', shop)), id).not.toContain(id));
    ['held-bills', 'remove-held', 'cash-in', 'cash-out', 'khata', 'supplier-bill', 'set-stock', 'removed'].forEach((id) => {
      expect(ids(commandsFor('/', shop)), id).toContain(id);
      expect(ids(commandsFor('/', owner)), id).not.toContain(id);
    });
    expect(ids(commandsFor('/', who('admin', RESTAURANT.filter((k) => k !== 'expenses'))))).not.toContain('expense');
  });

  it('typed by hand, a command that this person may not use stays an ordinary text', () => {
    const waiter = who('waiter');
    expect(readCommand('change price: tea 20', waiter)).toBeNull();
    expect(readCommand('/change price tea 20', waiter)).toEqual({ query: 'change price tea 20' });
    expect(COMMANDS.filter((c) => mayCommand(c, waiter)).every((command) => (command.hint ? TYPED[command.hint] : ['']).every((rest) => askOf({ command, rest }, waiter)))).toBe(true);
    expect(askOf({ command: COMMANDS.find((c) => c.id === 'change-price'), rest: 'tea 20' }, waiter)).toBeNull();
  });
});

describe('HELP5 an ordinary question stays what it was', () => {
  it.each(['cancel order 45', 'price of tea', 'bill 120', 'is bill 120 paid?', 'how do I cancel an order', 'bill printing: nothing comes out', 'discount: how much may a cashier give', 'કેવી રીતે બિલ છાપું', 'INV/26-27/000120', '1/2 kg'])('"%s" is not a command', (text) => {
    expect(readCommand(text, both)).toBeNull();
  });
  it('a sentence and its command mean the same', () => {
    const command = (id) => COMMANDS.find((c) => c.id === id);
    expect(askOf({ command: command('cancel-order'), rest: '45' }, owner).change.ask).toMatchObject(readChange('cancel order 45'));
    expect(askOf({ command: command('price'), rest: 'tea' }, owner).look).toEqual(readLook('price of tea'));
    // What is not said is asked by the card, never guessed; what is not understood opens nothing.
    expect(askOf({ command: command('change-price'), rest: 'paneer' }, owner).change.ask).toMatchObject({ kind: 'price', missing: 'value' });
    expect(askOf({ command: command('cancel-order'), rest: '45 and 46' }, owner)).toBeNull();
    expect(askOf({ command: command('cancel-order'), rest: '' }, owner)).toBeNull();
  });
});
