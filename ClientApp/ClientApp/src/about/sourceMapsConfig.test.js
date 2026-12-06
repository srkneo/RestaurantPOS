// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import viteConfig from '../../vite.config.js';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('Hidden source maps build config (BUGFIX1d1)', () => {
  it('enables hidden source maps and defines __APP_VERSION__ with dev fallback', () => {
    expect(viteConfig.build?.sourcemap).toBe('hidden');
    expect(viteConfig.define?.__APP_VERSION__).toBe(JSON.stringify(process.env.VITE_APP_VERSION || 'dev'));
  });

  it('keeps maps in a dedicated Dockerfile stage, strips them from nginx, and returns 404 for *.map', () => {
    const dockerfile = readFileSync(resolve(rootDir, 'Dockerfile'), 'utf8');
    const nginxConf = readFileSync(resolve(rootDir, 'nginx.conf'), 'utf8');
    expect(dockerfile).toMatch(/AS\s+maps\b/);
    expect(dockerfile).toMatch(/\.map/);
    expect(dockerfile).toMatch(/find\s+\/usr\/share\/nginx\/html\s+-name\s+'\*\.map'\s+-delete/);
    expect(nginxConf).toMatch(/location\s+~\*\s+\\\.map\$\s*\{[\s\S]*?return\s+404;/);
  });
});
