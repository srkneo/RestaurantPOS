import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('HOURS1 support hours', () => {
  it.each(['../../docs/legal/terms-of-service.md', 'src/components/legalText.js'])('%s says the new hours only', (path) => {
    expect(read(path)).toContain('Support hours are 10 AM–1 PM and 6–8 PM IST.');
    expect(read(path)).not.toContain('7–10 PM');
  });

  it.each(['en', 'gu', 'hi'])('the example on the Support page in %s has them too', (lang) => {
    expect(JSON.parse(read(`src/i18n/${lang}.json`))['support.hoursHint']).toMatch(/10( AM)? - 1.*6( PM)? - 8/);
  });
});
