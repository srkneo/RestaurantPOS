import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// CAFEFIX1 (Mahesh, 30 Dec 2026): hardware function-key badges (F2/F3/F4...) add clutter on narrow phone screens.
const css = readFileSync(fileURLToPath(new URL('./POSMenu.css', import.meta.url)), 'utf8');

describe('CAFEFIX1 mobile POS key hints', () => {
  it('hides .pos-key-hint inside the 575.98px phone media query', () => {
    const start = css.indexOf('@media (max-width: 575.98px)');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('\n/* Long menus:', start));
    expect(block).toContain('.pos-key-hint { display: none; }');
  });
});
