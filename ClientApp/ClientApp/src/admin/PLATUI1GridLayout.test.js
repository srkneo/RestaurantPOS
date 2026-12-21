import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// PLATUI1 (Mahesh, 21 Dec 2026): the Platform Businesses table overflowed horizontally and clipped the More button.
// Widening the page, tightening cell padding, centering numbers and allowing long names/subscriptions to wrap lets
// all 8 columns and row actions fit cleanly on desktop without affecting the mobile card layout.
const read = (name) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
const jsx = read('./PlatformPage.jsx');
const css = read('./PlatformPage.css');

describe('PLATUI1 platform businesses grid layout', () => {
  it('widens the platform page and tags numeric, date and subscription cells', () => {
    expect(jsx).toContain('className="pos-page pos-platform-page"');
    expect(jsx).toContain('<th className="pos-platform-num">{t(\'platform.outlets\')}</th>');
    expect(jsx).toContain('<th className="pos-platform-num">{t(\'platform.staff\')}</th>');
    expect(jsx).toContain('className="pos-platform-date"');
    expect(jsx).toContain('pos-platform-sub');
    expect(jsx).toContain('className="btn btn-outline-primary btn-sm px-2"');
  });

  it('defines compact desktop columns, hover state and wrapping rules without losing mobile cards', () => {
    expect(css).toMatch(/\.pos-platform-page\s*\{\s*max-width:\s*1400px;/);
    expect(css).toMatch(/\.pos-platform-table th,\s*\.pos-platform-table td\s*\{\s*padding:\s*10px 10px;/);
    expect(css).toMatch(/\.pos-platform-table tbody tr:hover\s*\{\s*background:\s*var\(--pos-hover\);/);
    expect(css).toMatch(/\.pos-platform-table td\.pos-platform-name-cell\s*\{[^}]*white-space:\s*normal;/);
    expect(css).toMatch(/\.pos-platform-table td\.pos-platform-sub\s*\{[^}]*white-space:\s*normal;/);
    expect(css).toMatch(/\.pos-platform-table \.pos-platform-num\s*\{[^}]*text-align:\s*center;/);
    expect(css).toMatch(/@media\s*\(max-width:\s*767\.98px\)/);
  });
});
