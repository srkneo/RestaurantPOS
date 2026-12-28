import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// 28 Dec 2026 (OFFA2a): an "await" at the top of main.jsx made the build put the styles of the screens before Bootstrap, so a hidden button was visible.
it('main.jsx has no await, so Bootstrap stays the first style and our own styles win', () => {
  const code = readFileSync(new URL('./main.jsx', import.meta.url), 'utf8').split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');
  expect(code).not.toMatch(/\bawait\b/);
  expect(code.indexOf('bootstrap.min.css')).toBeLessThan(code.indexOf('./theme.css'));
  expect(code.indexOf('./theme.css')).toBeLessThan(code.indexOf('./AppRouter.jsx'));
});
