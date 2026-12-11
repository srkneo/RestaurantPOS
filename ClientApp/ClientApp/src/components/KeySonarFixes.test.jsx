import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// KEY1b2 (Mahesh, 11 Dec 2026): SonarCloud failed PR 426 on Reliability (3 Major bugs S9383 + 1 S6848 in new code).
const read = (f) => readFileSync(resolve(__dirname, f), 'utf8');
const bill = read('./BillDialog.jsx');
const globalKeys = read('./GlobalKeys.jsx');
const orders = read('./OrderHistory.jsx');
const weight = read('./WeightDialog.jsx');

describe('KEY1b2 Sonar fixes for the KEY1b keys', () => {
  it('promises started by a key are marked as ignored with void (S9383)', () => {
    expect(bill).toContain('if (askReprint && bill) { void approveReprint(); return true; }');
    expect(globalKeys).toContain('if (to !== pathname) void navigate(to);');
    expect(orders).toContain('      void markDone(order);');
  });

  it('negative: the old unhandled calls are gone', () => {
    expect(bill).not.toContain('{ approveReprint(); return true; }');
    expect(globalKeys).not.toContain('if (to !== pathname) navigate(to);');
    expect(orders).not.toMatch(/^\s{6}markDone\(order\);/m);
  });

  it('the weight dialog reads its keys on the window, like ItemOptionsDialog (S6848)', () => {
    expect(weight).toContain("window.addEventListener('keydown', onKey);");
    expect(weight).toContain("window.removeEventListener('keydown', onKey);");
    expect(weight).toContain('keyRef.current = onKeyDown;');
    expect(weight).toContain('<div className="pos-overlay">');
  });

  it('negative: no div in the weight dialog has a key or click handler', () => {
    expect(weight).not.toMatch(/<div[^>]*onKeyDown=/);
    expect(weight).not.toMatch(/<div[^>]*onClick=/);
  });
});
