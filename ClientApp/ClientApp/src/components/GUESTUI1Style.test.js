import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const css = readFileSync(resolve(__dirname, './POSMenu.css'), 'utf8');
const jsx = readFileSync(resolve(__dirname, './CustomerCard.jsx'), 'utf8');

describe('GUESTUI1 POS guest card style', () => {
  it('styles the guest banner as a clean green-accent card with a soft-green group pill and right-aligned History button', () => {
    expect(jsx).toContain('pos-guest-group');
    expect(jsx).toContain('pos-guest-history ms-auto');
    expect(css).toMatch(/\.pos-field-guest \{[^}]*border-left:\s*4px solid var\(--pos-accent\)/);
    expect(css).toMatch(/\.pos-guest-group \{[^}]*background:\s*var\(--pos-accent-soft\)/);
    expect(css).toMatch(/\.pos-guest-history \{[^}]*border-radius:\s*999px/);
  });

  it('gives Phone and Short code enough width so numbers and placeholders do not clip', () => {
    expect(css).toMatch(/\.pos-field-phone \{[^}]*220px/);
    expect(css).toMatch(/\.pos-field-code \{[^}]*200px/);
  });

  it('removes the faint white-on-grey light badge class from the group pill (negative)', () => {
    expect(jsx).not.toContain('badge text-bg-light');
  });
});
