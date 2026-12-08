import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// IMG1f: the dish grid must never shrink inside the fixed-height desktop menu column (tiles with photos lost name and price).
const css = readFileSync(fileURLToPath(new URL('./POSMenu.css', import.meta.url)), 'utf8');

describe('POS menu grid on desktop', () => {
  it('the items grid does not shrink in the scrolling menu column', () => {
    expect(css).toMatch(/\.pos-menu > \.pos-items[^{]*\{[^}]*flex-shrink:\s*0/);
  });
  it('the desktop menu column still scrolls', () => {
    expect(css).toMatch(/\.pos-menu \{ overflow-y: auto; \}/);
  });
});
