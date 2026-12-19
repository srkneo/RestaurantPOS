import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// CHIP1 (Mahesh, 19 Dec 2026): the category row scrolls by itself, and its 2px bottom padding cut off the ring of a
// category in focus (3px outline, 2px away) at the top and bottom. The row now has room for the whole ring.
const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
const menuCss = read('./POSMenu.css');
const keysCss = read('./posKeys.css');

describe('CHIP1 category ring', () => {
  it('the category row has room for the whole focus ring on every side', () => {
    const ring = keysCss.match(/\.pos-screen \.pos-chip:focus-visible \{[^}]*outline: (\d+)px solid[^}]*outline-offset: (\d+)px/);
    expect(ring).not.toBeNull();
    const needed = Number(ring[1]) + Number(ring[2]);
    const row = menuCss.match(/\.pos-chips \{ display: flex; gap: 8px; overflow-x: auto; padding: (\d+)px; \}/);
    expect(row).not.toBeNull();
    expect(Number(row[1])).toBeGreaterThanOrEqual(needed);
  });

  it('negative: the old 2px bottom padding is gone', () => {
    expect(menuCss).not.toContain('.pos-chips { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; }');
  });
});
