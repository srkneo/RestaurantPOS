import { describe, expect, it } from 'vitest';
import { mayChange, readChange, asksForList } from './changeParse';

const said = (text) => {
  const hit = readChange(text);
  if (hit) delete hit.first;
  return hit;
};

describe('HELP4 what somebody wants to have changed', () => {
  it.each([
    ['cancel order 45', { kind: 'order-cancel', number: '45' }],
    ['please cancel order no. 45', { kind: 'order-cancel', number: '45' }],
    ['can you cancel token 45', { kind: 'order-cancel', number: '45' }],
    ['I want to cancel order #45', { kind: 'order-cancel', number: '45' }],
    ['delete order 45', { kind: 'order-cancel', number: '45' }],
    ['cancel the order of table 5', { kind: 'order-cancel', table: '5' }],
    ['cancel order 45 because the customer left', { kind: 'order-cancel', number: '45', reason: 'the customer left' }],
    ['order 45 cancel karo', { kind: 'order-cancel', number: '45' }],
    ['order 45 radd kari do', { kind: 'order-cancel', number: '45' }],
    ['45 number no order cancel karvo che', { kind: 'order-cancel', number: '45' }],
    ['ઓર્ડર ૪૫ રદ કરો', { kind: 'order-cancel', number: '45' }],
    ['ઓર્ડર 45 કેન્સલ કરી દો', { kind: 'order-cancel', number: '45' }],
    ['ऑर्डर ४५ रद्द करो', { kind: 'order-cancel', number: '45' }],
    ['मुझे ऑर्डर 45 कैंसल करना है', { kind: 'order-cancel', number: '45' }],
    ['cancel order', { kind: 'order-cancel' }],
    ['move order 45 to table 7', { kind: 'order-move', number: '45', to: '7' }],
    ['move table 5 to table 7', { kind: 'order-move', table: '5', to: '7' }],
    ['move table 5 to 7', { kind: 'order-move', table: '5', to: '7' }],
    ['shift to table 7 from table 5', { kind: 'order-move', table: '5', to: '7' }],
    ['change table of order 45 to A7', { kind: 'order-move', number: '45', to: 'a7' }],
    ['table 5 ko table 7 pe shift karo', { kind: 'order-move', table: '5', to: '7' }],
    ['ટેબલ 5 ને ટેબલ 7 પર ખસેડો', { kind: 'order-move', table: '5', to: '7' }],
    ['टेबल 5 को टेबल 7 पर शिफ्ट करो', { kind: 'order-move', table: '5', to: '7' }],
    ['move table 5', { kind: 'order-move', table: '5', missing: 'to' }],
    ['change quantity of paneer tikka in order 45 to 3', { kind: 'order-quantity', number: '45', name: 'paneer tikka', value: 3 }],
    ['order 45 paneer 3 kar do', { kind: 'order-quantity', number: '45', name: 'paneer', value: 3 }],
    ['make cola 4 in order 45', { kind: 'order-quantity', number: '45', name: 'cola', value: 4 }],
    ['remove cola from order 45', { kind: 'order-quantity', number: '45', name: 'cola', value: 0 }],
    ['cancel paneer in order 45', { kind: 'order-quantity', number: '45', name: 'paneer', value: 0 }],
    ['ઓર્ડર 45 માંથી કોલા કાઢો', { kind: 'order-quantity', number: '45', name: 'કોલા', value: 0 }],
    ['change the price of paneer to 220', { kind: 'price', name: 'paneer', value: 220 }],
    ['change price of milk to Rs 1,250.50', { kind: 'price', name: 'milk', value: 1250.5 }],
    ['paneer no bhav 220 karo', { kind: 'price', name: 'paneer', value: 220 }],
    ['paneer tikka ka rate 240 kar do', { kind: 'price', name: 'paneer tikka', value: 240 }],
    ['પનીરનો ભાવ ૨૨૦ કરો', { kind: 'price', name: 'પનીર', value: 220 }],
    ['पनीर का दाम 220 करो', { kind: 'price', name: 'पनीर', value: 220 }],
    ['change the price of paneer', { kind: 'price', name: 'paneer', missing: 'value' }],
    ['mark paneer tikka sold out', { kind: 'soldout', name: 'paneer tikka' }],
    ['paneer khatam karo', { kind: 'soldout', name: 'paneer' }],
    ['પનીર ખલાસ કરો', { kind: 'soldout', name: 'પનીર' }],
    ['make paneer available again', { kind: 'available', name: 'paneer' }],
    ['paneer chalu karo', { kind: 'available', name: 'paneer' }],
    ['switch on masala dosa', { kind: 'available', name: 'masala dosa' }],
    ['switch off masala dosa', { kind: 'off', name: 'masala dosa' }],
    ['paneer band karo', { kind: 'off', name: 'paneer' }],
    ['delete paneer tikka', { kind: 'remove', name: 'paneer tikka' }],
    ['remove dish paneer tikka from the menu', { kind: 'remove', name: 'paneer tikka' }],
    ['મેનુમાંથી પનીર કાઢી નાખો', { kind: 'remove', name: 'પનીર' }],
    ['set stock of sugar to 45', { kind: 'stock', name: 'sugar', value: 45 }],
    ['sugar stock 45.5 karo', { kind: 'stock', name: 'sugar', value: 45.5 }],
    ['remove held bill of Meena', { kind: 'held-remove', name: 'meena' }],
    ['hold bill meena kadhi nakho', { kind: 'held-remove', name: 'meena' }],
    ['delete the bill on hold', { kind: 'held-remove' }],
  ])('%s', (text, wanted) => expect(said(text)).toEqual(wanted));

  // Not sure, or not ours: the ready answers and the look-up say how it is done.
  it.each([
    'how do I cancel order 45', 'how to change the price of paneer', 'why was order 45 cancelled', 'who cancelled order 45', 'is order 45 cancelled', 'cancelled order 45', 'was the price of paneer changed to 220?',
    'order 45 cancel nathi thatu', 'order 45 cancel kevi rite karvo', 'order 45 cancel thayo', 'ऑर्डर 45 कैसे रद्द करें', 'ઓર્ડર 45 કેવી રીતે રદ કરવો', 'cannot cancel order 45', 'do not cancel order 45', 'order 45 cancel mat karo',
    'cancel bill 120', 'delete bill 120', 'void bill 120', 'बिल 120 रद्द करो', 'બિલ 120 કાઢી નાખો', 'change the total of bill 120 to 500', 'refund 500 to meena', 'delete payment of 200',
    'change gst of paneer to 5', 'set tax to 18', 'change mrp of sugar to 60', 'delete staff ravi', 'change password of asha', 'change role of asha to manager', 'remove discount of 10', 'delete category mains',
    'cancel all orders', 'delete all dishes', 'badha order cancel karo', 'sab order cancel karo', 'cancel order 45 and 46', 'cancel order 45 and order 46', 'change price of paneer to 220 and cola to 60', 'cancel every order',
    'increase price of milk by 2', 'raise the price of milk 10%', 'set price of paneer to -5', 'add 2 cola to order 45', 'add 10 to stock of sugar', 'order 45 aur ek cola', 'change order 45', 'change chicken 65 in order 45',
    'cancel subscription', 'cancel my plan', 'delete reservation 5', 'price of paneer', 'paneer 220', 'order 45', 'table 5', 'cancel', 'delete', '', '   ', 'paneer', 'cancel order 45?', 'remove order from printer 2',
    'set price of tea 250 g to 95.50', 'do I cancel order 45', 'set stock of sugar 5 to 10', 'move', 'move table', 'order 45.5 cancel', 'cancel order 0', 'change price', 'delete 5', 'print order 45', 'send bill to meena',
  ])('offers nothing for: %s', (text) => expect(readChange(text)).toBeNull());

  it('puts only a complete wish on top', () => {
    expect(['cancel order 45', 'move table 5 to 7', 'change the price of paneer to 220', 'remove held bill of Meena'].map((s) => readChange(s).first)).toEqual([true, true, true, true]);
    expect(['cancel order', 'move table 5', 'change the price of paneer', 'delete the bill on hold'].map((s) => readChange(s).first)).toEqual([false, false, false, false]);
  });

  it('offers a change only to who may do it, and says what it means in this shop', () => {
    const who = (roles, features) => ({ roles, keys: features, has: (key) => features.includes(key) });
    const [cafe, grocery] = [['tables'], ['retail']];
    const may = (text, roles, features) => mayChange(readChange(text), who(roles, features))?.kind ?? null;
    expect(['admin', 'manager', 'cashier', 'waiter', 'kitchen'].map((r) => may('cancel order 45', [r], cafe))).toEqual(['order-cancel', 'order-cancel', 'order-cancel', null, null]);
    expect(['admin', 'waiter', 'kitchen'].map((r) => may('move table 5 to 7', [r], cafe))).toEqual(['order-move', 'order-move', null]);
    expect(['manager', 'cashier'].map((r) => may('change the price of paneer to 220', [r], cafe))).toEqual(['price', null]);
    expect([may('switch off tea', ['admin'], cafe), may('switch off tea', ['admin'], grocery)]).toEqual(['soldout', 'remove']);
    expect([may('cancel order 45', ['admin'], grocery), may('mark tea sold out', ['admin'], grocery), may('set stock of tea to 5', ['admin'], cafe), may('move table 5 to 7', ['admin'], ['tokens', 'stock'])]).toEqual([null, null, null, null]);
    expect([may('remove held bill of Meena', ['cashier'], grocery), may('remove held bill of Meena', ['waiter'], grocery), may('set stock of tea to 5', ['cashier'], grocery)]).toEqual(['held-remove', null, null]);
  });

  it('knows when the list of changes is meant', () => {
    ['undo', 'Undo last change', 'changes made here', 'પાછું લાવો', 'वापस लाओ'].forEach((s) => expect(asksForList(s), s).toBe(true));
    ['undo order 45', 'how do i undo', 'change', ''].forEach((s) => expect(asksForList(s), s).toBe(false));
  });
});
