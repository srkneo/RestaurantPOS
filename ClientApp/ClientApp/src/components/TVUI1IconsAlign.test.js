import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

const css = fs.readFileSync(path.join(process.cwd(), 'src/components/TableViewPage.css'), 'utf8');
const jsx = fs.readFileSync(path.join(process.cwd(), 'src/components/TableViewPage.jsx'), 'utf8');

describe('TVUI1 table view icon alignment', () => {
  it('widens Table view columns to at least 144px so 3 icon buttons never overlap the next table', () => {
    expect(jsx).toContain('pos-table-tiles tv-tiles');
    expect(css).toMatch(/\.tv-tiles \{[^}]*minmax\(144px, 1fr\)/);
  });

  it('constrains icon buttons cleanly inside the tile width with centered icons', () => {
    expect(css).toMatch(/\.tv-tile-icons \{[^}]*width: 100%/);
    expect(css).toMatch(/\.tv-icon-btn \{[^}]*flex: 1 1 0;[^}]*min-width: 0;[^}]*max-width: 44px;[^}]*padding: 0;/);
    expect(css).toMatch(/\.tv-icon-btn \{[^}]*align-items: center;[^}]*justify-content: center;/);
  });
});
