import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// CLDFIX1 (Mahesh, 30 Dec 2026): avoid truncating names like "QA - Cloud Kitchen" on 1280-1590px laptops.
const css = readFileSync(fileURLToPath(new URL('../theme.css', import.meta.url)), 'utf8');

describe('CLDFIX1 header business name width', () => {
  it('gives .pos-store-brand 195px max-width on 901-1590px screens', () => {
    expect(css).toContain('.pos-header .pos-store-brand { max-width: 195px; }');
  });
});
