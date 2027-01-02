import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('TABFIX1: only on a tablet the cells of a list may take two lines, and an amount never does', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/theme.css'), 'utf8');
  const rule = '.pos-page .pos-cards-table > tbody > tr > td.text-nowrap:not(.text-end) { white-space: normal !important; }';
  expect(css.split(rule)).toHaveLength(2);
  const before = css.slice(0, css.indexOf(rule));
  expect(before.slice(before.lastIndexOf('@media'))).toMatch(/^@media \(min-width: 641px\) and \(max-width: 1000px\) \{/);
});
