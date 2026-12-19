import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// LAYOUT1 (Mahesh, 19 Dec 2026): the buttons under the order total took about 380px; now KOT & bill and Bill only sit
// side by side and the smaller buttons (Advance order, Clear order, Hold, Open item, Held) share rows, so more of the
// order list shows.
const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
const jsx = read('./POSMenu.jsx');
const css = read('./POSMenu.css');
const block = (cls) => {
  const at = jsx.indexOf(`<div className="${cls}">`);
  expect(at, cls).toBeGreaterThan(-1);
  return jsx.slice(at, jsx.indexOf('</div>', at));
};

describe('LAYOUT1 POS action buttons', () => {
  it('KOT & bill and Bill only share one row', () => {
    const row = block('pos-actions-row');
    expect(row).toContain('pos-place-bill');
    expect(row).toContain('pos-bill-only');
  });

  it('the smaller buttons share rows', () => {
    const small = block('pos-actions-small');
    for (const key of ['AdvanceOrderButton', "t('pos.clearOrder')", "t('hold.button')", "t('openItem.button')", "t('hold.list'"]) {
      expect(small).toContain(key);
    }
  });

  it('both rows are grids and the buttons are lower', () => {
    expect(css).toMatch(/\.pos-actions-row \{ display: grid;/);
    expect(css).toMatch(/\.pos-actions-small \{ display: grid;/);
    expect(css).toMatch(/\.pos-actions-small \.btn \{ min-height: 40px;/);
    expect(css).toMatch(/\.pos-place \{ min-height: 52px;/);
  });

  it('negative: Place order stays one full-width button outside the rows', () => {
    expect(block('pos-actions-row')).not.toContain('pos-place"');
    expect(block('pos-actions-small')).not.toContain('placeOrder(false)');
    expect(css).not.toContain('.pos-place { min-height: 60px;');
  });
});
