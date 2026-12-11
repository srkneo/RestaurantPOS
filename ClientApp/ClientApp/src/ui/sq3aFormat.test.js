import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { newClientId } from './format';

// SQ3a (Sonar High javascript:S7767, 11 Dec 2026): the fallback id uses Math.trunc, not | 0.
const source = readFileSync(resolve(__dirname, './format.js'), 'utf8');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('SQ3a newClientId fallback without crypto.randomUUID', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('uses Math.trunc for the random hex digit', () => {
    expect(source).toContain('const r = Math.trunc(Math.random() * 16);');
  });

  it('negative: the bitwise | 0 is gone', () => {
    expect(source).not.toContain('(Math.random() * 16) | 0');
  });

  it('makes a version 4 id when the browser has no randomUUID', () => {
    vi.stubGlobal('crypto', {});
    expect(newClientId()).toMatch(uuid);
  });

  it('lowest and highest random values still give valid digits', () => {
    vi.stubGlobal('crypto', {});
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(newClientId()).toBe('00000000-0000-4000-8000-000000000000');
    random.mockReturnValue(0.9999999);
    expect(newClientId()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });
});
