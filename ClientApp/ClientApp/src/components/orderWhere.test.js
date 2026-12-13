import { describe, it, expect } from 'vitest';
import { translate } from '../i18n/I18nContext';
import { orderWhere } from './orderWhere';

// PRN7b (Mahesh, 13 Dec): the Orders page showed 'Takeaway ·' with a lone dot when the order had no customer name.
const t = (key, vars) => translate('en', key, vars);

describe('PRN7b orderWhere', () => {
  it('a takeaway with a name shows the name after the dot', () => {
    expect(orderWhere(t, { orderType: 'Takeaway', customerName: 'Ravi' })).toBe('Takeaway · Ravi');
  });

  it('negative: a takeaway without a name, or with only spaces, shows Takeaway only', () => {
    expect(orderWhere(t, { orderType: 'Takeaway', customerName: null })).toBe('Takeaway');
    expect(orderWhere(t, { orderType: 'Takeaway', customerName: '   ' })).toBe('Takeaway');
    expect(orderWhere(t, { orderType: 'Takeaway' })).toBe('Takeaway');
  });

  it('a dine-in order shows its table number, or the table id when the table is not loaded', () => {
    expect(orderWhere(t, { orderType: 'DineIn', table: { tableNumber: 4 }, tableId: 9 })).toBe('Table 4');
    expect(orderWhere(t, { orderType: 'DineIn', tableId: 9 })).toBe('Table 9');
  });
});
