import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// PRN5af (Mahesh, 10 Dec 2026): SonarCloud failed PR 405 on Reliability (2 Medium issues in new code).
const wizard = readFileSync(resolve(__dirname, './PrinterSetupWizard.jsx'), 'utf8');
const direct = readFileSync(resolve(__dirname, './directPrint.js'), 'utf8');

describe('PRN5af Sonar fixes in the printer setup', () => {
  it('the overlay of the printer setup has no click handler (S6848); Cancel and the close button still close it', () => {
    expect(wizard).toContain('<div className="pos-overlay">');
    expect(wizard).toContain('onClose={cancel}');
  });

  it('negative: no non-native element in the printer setup gets onClick', () => {
    expect(wizard).not.toMatch(/<div[^>]*onClick=/);
    expect(wizard).not.toContain('e.stopPropagation()');
  });

  it('the fonts wait checks that document.fonts exists, not its ready promise (S6544)', () => {
    expect(direct).toContain("if (typeof document === 'undefined' || !document.fonts) return;");
  });

  it('negative: a promise is never used as a condition in the fonts wait', () => {
    expect(direct).not.toContain('!document.fonts?.ready');
    expect(direct).toContain('await Promise.race([document.fonts.ready');
  });
});
