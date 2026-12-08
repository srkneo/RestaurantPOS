import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// IMG1e: Find photo shows Pixabay thumbnails (https://cdn.pixabay.com/...), so img-src must allow that one host and nothing wider.
const conf = readFileSync(fileURLToPath(new URL('../nginx.conf', import.meta.url)), 'utf8');
const csp = conf.match(/Content-Security-Policy "([^"]+)"/)?.[1] ?? '';
const imgSrc = (csp.split(';').map((p) => p.trim()).find((p) => p.startsWith('img-src')) ?? '').split(/\s+/).slice(1);

describe('nginx Content-Security-Policy img-src', () => {
  it('allows our own images, data/blob previews and Pixabay thumbnails', () => {
    expect(imgSrc).toEqual(expect.arrayContaining(["'self'", 'data:', 'blob:', 'https://cdn.pixabay.com']));
  });

  it('does not open images to every site', () => {
    expect(imgSrc).not.toContain('*');
    expect(imgSrc).not.toContain('https:');
    expect(imgSrc).not.toContain('http:');
    expect(imgSrc.filter((s) => s.startsWith('http'))).toEqual(['https://cdn.pixabay.com']);
  });
});
