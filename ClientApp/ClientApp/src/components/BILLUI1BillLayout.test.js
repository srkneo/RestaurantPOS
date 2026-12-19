import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// BILLUI1 (Mahesh, 19 Dec 2026): the bill window looked cluttered. The extra actions now sit in one row of small buttons,
// the payment in one box (method, exact-amount buttons, amount and cash received side by side) and the bottom buttons
// in a grid. The behaviour tests of the bill window (BillDialog*.test.jsx) still run unchanged.
const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
const jsx = read('./BillDialog.jsx');
const css = read('./BillDialog.css');
const between = (from, to) => {
  const a = jsx.indexOf(from);
  expect(a, from).toBeGreaterThan(-1);
  const b = jsx.indexOf(to, a);
  expect(b, to).toBeGreaterThan(a);
  return jsx.slice(a, b);
};

describe('BILLUI1 bill window layout', () => {
  it('the extra actions sit together in one row', () => {
    const extras = between('className="pos-bill-extras"', 'className="pos-bill-pay"');
    for (const part of ['setComping(true)', '<SplitSharesPanel', 'setTipOpen(true)', '<BuyerGstForm', '<DueSection', 'onClick={waive}']) {
      expect(extras).toContain(part);
    }
  });

  it('the payment is one box with amount and cash received side by side', () => {
    const pay = between('className="pos-bill-pay"', '{voiding && (');
    expect(pay).toContain('pos-bill-methods');
    expect(pay).toContain('pos-bill-exact');
    const amounts = between('className="pos-bill-amounts"', '{method === \'Cash\' && hasValidAmount');
    expect(amounts).toContain('id="bill-amount"');
    expect(amounts).toContain('id="bill-tendered"');
    expect(pay).toContain('{t(\'bill.record\')}');
  });

  it('rows are grids that wrap on a phone, and Due stands out', () => {
    expect(css).toMatch(/\.pos-bill-extras \{ display: flex; flex-wrap: wrap;/);
    expect(css).toMatch(/\.pos-bill-amounts \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax\(140px, 1fr\)\);/);
    expect(css).toMatch(/\.pos-bill-dialog \.pos-dialog-actions \{ display: grid;/);
    expect(css).toMatch(/\.pos-bill-summary > div:last-child strong \{ font-size: 24px;/);
  });

  it('negative: the split panel is not in the payment box any more, and tip is not a plain link', () => {
    expect(between('className="pos-bill-pay"', '{voiding && (')).not.toContain('<SplitSharesPanel');
    expect(jsx).not.toContain('className="btn btn-link px-0 align-self-start" onClick={() => setTipOpen(true)}');
  });
});
