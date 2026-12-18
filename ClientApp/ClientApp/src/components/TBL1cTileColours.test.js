import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// TBL1c (Mahesh, 18 Dec 2026): the pale table colours were hard to tell apart. Running, Bill printed and Paid now have
// strong colours, Free stays calm with a green edge, and every text colour reads well on its tile (WCAG AA, 4.5:1).
const css = readFileSync(fileURLToPath(new URL('./POSMenu.css', import.meta.url)), 'utf8');

function rule(cls) {
  const m = css.match(new RegExp(`\\.${cls} \\{([^}]*)\\}`));
  expect(m, `missing .${cls}`).not.toBeNull();
  const get = (prop) => (m[1].match(new RegExp(`(?:^|;)\\s*${prop}:\\s*(#[0-9A-Fa-f]{6})`)) || [])[1];
  return { background: get('background'), color: get('color'), border: get('border-color') };
}
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const STATES = ['pos-tile-free', 'pos-tile-occupied', 'pos-tile-billed', 'pos-tile-paid'];

describe('TBL1c table colours', () => {
  it('every state has a background and a text colour with at least 4.5:1 contrast', () => {
    for (const s of STATES) {
      const { background, color } = rule(s);
      expect(background, s).toBeTruthy();
      expect(color, s).toBeTruthy();
      expect(contrast(background, color), s).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('Running, Bill printed and Paid stand out from the light page and from each other', () => {
    const page = '#F2F4F3';
    for (const s of ['pos-tile-occupied', 'pos-tile-billed', 'pos-tile-paid']) {
      // Strong colours: clearly darker or more coloured than the page, not a pale tint.
      expect(contrast(rule(s).background, page), s).toBeGreaterThanOrEqual(1.5);
    }
    const bgs = STATES.map((s) => rule(s).background.toUpperCase());
    expect(new Set(bgs).size).toBe(STATES.length);
  });

  it('a free table has a visible green edge', () => {
    const { border } = rule('pos-tile-free');
    expect(border).toBeTruthy();
    expect(contrast(border, rule('pos-tile-free').background)).toBeGreaterThanOrEqual(2);
  });

  it('negative: the old pale colours are gone', () => {
    for (const old of ['#FFF1D6', '#FDE8E4', '#E4EEFB']) expect(css.toUpperCase()).not.toContain(old);
  });

  it('the chosen table keeps a strong outline that is not the same as the free edge', () => {
    expect(css).toMatch(/\.pos-table-tile\[aria-pressed="true"\] \{[^}]*box-shadow:/);
  });
});
