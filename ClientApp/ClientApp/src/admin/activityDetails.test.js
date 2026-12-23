import { describe, it, expect } from 'vitest';
import { describeDetails, typeName } from './activityDetails';

describe('activity details', () => {
  it('shows a change as before → after', () => {
    expect(describeDetails('{"changes":{"Price":[18,20]}}')).toBe('Price: 18 → 20');
    expect(describeDetails('{"changes":{"Price":[18,20],"Name":["Tea","Masala tea"]}}')).toBe('Price: 18 → 20; Name: Tea → Masala tea');
  });

  it('shows only the new value for a created row and the old value for a deleted row', () => {
    expect(describeDetails('{"changes":{"Name":[null,"Snacks"]}}')).toBe('Name: Snacks');
    expect(describeDetails('{"changes":{"Name":["Snacks",null]}}')).toBe('Name: Snacks');
  });

  it('shows empty texts and objects readably', () => {
    expect(describeDetails('{"changes":{"Note":["",null]}}')).toBe('Note: –');
    expect(describeDetails('{"changes":{"Options":[null,{"size":"L"}]}}')).toBe('Options: {"size":"L"}');
  });

  it('shows support and approval texts as they are', () => {
    expect(describeDetails('{"support":"Support session started by mahesh@vyom.in"}')).toBe('Support session started by mahesh@vyom.in');
    expect(describeDetails('{"approval":"Discount 20% approved by Ravi"}')).toBe('Discount 20% approved by Ravi');
  });

  it('shows other objects as key: value', () => {
    expect(describeDetails('{"reason":"Customer left","table":4}')).toBe('reason: Customer left; table: 4');
  });

  it('shows text that is not JSON as it is, and nothing for no details', () => {
    expect(describeDetails('plain old text')).toBe('plain old text');
    expect(describeDetails('{broken')).toBe('{broken');
    expect(describeDetails(null)).toBe('');
    expect(describeDetails(undefined)).toBe('');
    expect(describeDetails('')).toBe('');
    expect(describeDetails('42')).toBe('42');
  });

  it('ACT1 lists only the settings that changed, in words', () => {
    const before = { upiId: 'old@upi', dueEnabled: false, paperWidth: 80, qrOrderingEnabled: true, defaultMenuId: null };
    const after = { paperWidth: 58, upiId: 'new@upi', dueEnabled: true, qrOrderingEnabled: true, defaultMenuId: null };
    const row = JSON.stringify({ changes: { Settings: [JSON.stringify(before), JSON.stringify(after)] } });
    expect(describeDetails(row)).toBe('UPI ID: old@upi → new@upi; Due enabled: off → on; Paper width: 80 → 58');
    expect(describeDetails(JSON.stringify({ changes: { Settings: [before, after], Name: ['Tea', 'Chai'] } })))
      .toBe('UPI ID: old@upi → new@upi; Due enabled: off → on; Paper width: 80 → 58; Name: Tea → Chai');
  });

  it('ACT1 a new setting is shown only when it is switched on or filled in', () => {
    const row = (from, to) => describeDetails(JSON.stringify({ changes: { Settings: [JSON.stringify(from), JSON.stringify(to)] } }));
    expect(row({ a: 1 }, { a: 1, askGuests: true, feedbackOnBill: false, googleReviewUrl: null })).toBe('Ask guests: on');
    expect(row({ a: 1, googleReviewUrl: 'x' }, { a: 1 })).toBe('Google review URL: x → –');
    expect(row({ b: 2, a: 1 }, { a: 1, b: 2 })).toBe('');
  });

  it('ACT1 negative: a text that only looks like code, and a first value, are shown as they are', () => {
    expect(describeDetails('{"changes":{"Note":["{half","{other"]}}')).toBe('Note: {half → {other');
    expect(describeDetails(JSON.stringify({ changes: { Settings: [null, '{"a":1}'] } }))).toBe('Settings: {"a":1}');
  });

  it('turns type names into words', () => {
    expect(typeName('MenuItem')).toBe('Menu item');
    expect(typeName('KitchenOrder')).toBe('Kitchen order');
    expect(typeName('Support')).toBe('Support');
    expect(typeName('')).toBe('');
    expect(typeName(null)).toBe('');
  });
});
