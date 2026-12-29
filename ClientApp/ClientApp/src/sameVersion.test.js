import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILDS, compare, message, shouldReport } from '../../../scripts/check-versions.mjs';

const root = resolve(process.cwd(), '../..');
const installers = ['restaurant', 'grocery'].flatMap((edition) => [false, true].map((shop) => ({ edition, shop, url: `/app/windows/${edition}-${shop}.exe` })));
const good = {
  version: '3.2.6', about: { version: '3.2.6' }, windows: { version: '3.2.6', installers }, android: { version: '3.2.6' },
  assets: ['allinone-pos-3.2.6.apk', 'allinone-pos-offline-3.2.6.apk', 'maps-3.2.6.zip'],
};

describe('SAMEVER1 the five versions of a release', () => {
  it('says that all five are the same', () => {
    const result = compare(good);
    expect(result).toEqual({ behind: [], waiting: [], same: ['Online version', 'Windows app', 'Shop PC', 'Android online', 'Android offline'] });
    expect(message('3.2.6', result)).toMatch(/^✅ 3\.2\.6 is the same everywhere: Online version, Windows app/);
  });

  it('without a signing key the Android apps wait and are no alarm', () => {
    const result = compare({ ...good, android: null, assets: ['allinone-pos-3.2.6-debug.apk', 'allinone-pos-offline-3.2.6-debug.apk'] });
    expect(result.behind).toEqual([]);
    expect(message('3.2.6', result)).toMatch(/✅[\s\S]*waits for the signing key: Android online, Android offline/);
  });

  it.each([
    ['the website', { about: { version: '3.2.5' } }, ['Online version: 3.2.5']],
    ['a website that does not answer', { about: null, windows: null }, ['Online version: missing', 'Windows app: missing', 'Shop PC: missing']],
    ['old installers', { windows: { version: '3.2.5', installers } }, ['Windows app: 3.2.5', 'Shop PC: 3.2.5']],
    ['no Shop PC installers', { windows: { version: '3.2.6', installers: installers.filter((i) => !i.shop) } }, ['Shop PC: missing']],
    ['one installer less', { windows: { version: '3.2.6', installers: installers.slice(1) } }, ['Windows app: the installer for restaurant is missing']],
    ['a download that does not open', { broken: ['/app/windows/grocery-true.exe'] }, ['Shop PC: the installer for grocery is missing']],
    ['no offline app', { assets: ['allinone-pos-3.2.6.apk'] }, ['Android offline: missing']],
    ['one app signed and the other not', { assets: ['allinone-pos-3.2.6.apk', 'allinone-pos-offline-3.2.6-debug.apk'] }, ['Android offline: missing']],
    ['an app of another version', { assets: ['allinone-pos-3.2.5.apk', 'allinone-pos-offline-3.2.5.apk'] }, ['Android online: missing', 'Android offline: missing']],
    ['an old app on the website', { android: { version: '3.2.5' } }, ['Android online on the website: 3.2.5']],
  ])('names %s (negative)', (_, change, behind) => {
    const result = compare({ ...good, ...change });
    expect(result.behind).toEqual(behind);
    expect(message('3.2.6', result)).toMatch(/^⚠️ Not everything is at 3\.2\.6/);
  });

  it('only the last of the three builds reports, and none while another is busy (negative)', () => {
    const runs = BUILDS.map((workflowName, i) => ({ workflowName, databaseId: 10 + i, headBranch: 'v3.2.6', status: 'completed', updatedAt: `2026-12-29T1${i}:00:00Z` }));
    expect(shouldReport(runs, 'v3.2.6', '12')).toBe(true);
    expect(shouldReport(runs, 'v3.2.6', '10')).toBe(false);
    expect(shouldReport(runs, 'v3.2.6', '')).toBe(true);
    const busy = runs.map((r) => (r.databaseId === 11 ? { ...r, status: 'in_progress' } : r));
    expect(shouldReport(busy, 'v3.2.6', '12')).toBe(false);
    // Built again after a failure: the first try does not count any more.
    expect(shouldReport([...runs, { ...runs[1], databaseId: 20, updatedAt: '2026-12-29T18:00:00Z' }], 'v3.2.6', '20')).toBe(true);
  });

  it('the workflow waits for exactly these builds, and they have these names', () => {
    const read = (name) => readFileSync(resolve(root, '.github/workflows', name), 'utf8');
    expect(read('versions.yml')).toContain(`workflows: [${BUILDS.map((b) => `'${b}'`).join(', ')}]`);
    expect(['release.yml', 'windows-release.yml', 'android-release.yml'].map((f) => /^name: (.*)$/m.exec(read(f))[1].trim())).toEqual(BUILDS);
  });
});
