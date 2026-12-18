import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// GRID2 (Mahesh, 18 Dec 2026): on a laptop the item grid scrolls by itself, and its 2px padding cut off the ring of a
// tile in focus (3px outline, 2px away) at the right edge. The grid now has room for the whole ring.
const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
const menuCss = read('./POSMenu.css');
const keysCss = read('./posKeys.css');

describe('GRID2 tile ring', () => {
  it('the scrolling item grid has room for the whole focus ring on every side', () => {
    const ring = keysCss.match(/\.pos-screen \.pos-item:focus-visible,[^{]*\{[^}]*outline: (\d+)px solid[^}]*outline-offset: (\d+)px/);
    expect(ring).not.toBeNull();
    const needed = Number(ring[1]) + Number(ring[2]);
    const grid = menuCss.match(/\.pos-menu > \.pos-items \{[^}]*overflow-y: auto;[^}]*padding: (\d+)px (\d+)px (\d+)px;/);
    expect(grid).not.toBeNull();
    expect(Number(grid[1])).toBeGreaterThanOrEqual(needed);
    expect(Number(grid[2])).toBeGreaterThanOrEqual(needed);
  });

  it('negative: the old 2px padding is gone', () => {
    expect(menuCss).not.toContain('align-content: start; padding: 2px 2px 16px;');
  });
});
