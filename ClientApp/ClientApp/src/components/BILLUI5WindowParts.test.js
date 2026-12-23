import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// BILLUI5 (23 Dec 2026): on a laptop screen (800 px high) the item lines in the bill window were squeezed to a thin strip,
// because a list that can scroll may shrink to nothing in a column. The window scrolls as a whole instead.
const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');

describe('BILLUI5 parts of a window keep their height', () => {
  it('nothing in a column window is squeezed', () => {
    expect(read('../theme.css')).toMatch(/\.pos-dialog\.d-flex\.flex-column > \* \{ flex-shrink: 0; \}/);
  });

  it('the bill window is such a window, and its item list still scrolls by itself when it is long', () => {
    expect(read('./BillDialog.jsx')).toContain('className="pos-dialog pos-bill-dialog d-flex flex-column gap-3"');
    expect(read('./BillDialog.css')).toMatch(/\.pos-bill-items \{[^}]*max-height: 160px; overflow-y: auto;/);
  });

  it('negative: the window itself still ends inside the screen and scrolls', () => {
    expect(read('./BillDialog.css')).toMatch(/\.pos-bill-dialog \{[^}]*max-height: calc\(100vh - 32px\); overflow-y: auto; \}/);
  });
});
