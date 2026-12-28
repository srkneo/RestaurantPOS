// TESTS1: what the page Manual tests counts, picks and writes. No screen in here.
export const RESULTS = ['Pass', 'Fail', 'Blocked'];

// "Phone, Chrome": enough to see where a test was done.
export function deviceName(agent = navigator.userAgent) {
  const kind = /iPad|Tablet|Android(?!.*Mobile)/i.test(agent) ? 'Tablet' : /Mobi|iPhone/i.test(agent) ? 'Phone' : 'PC';
  const app = [[/AllInOnePOS/i, 'Windows app'], [/Edg/, 'Edge'], [/OPR/, 'Opera'], [/Firefox/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']].find(([rx]) => rx.test(agent));
  return app ? `${kind}, ${app[1]}` : kind;
}

export function countOf(sections, results) {
  const count = { Pass: 0, Fail: 0, Blocked: 0, none: 0, all: 0 };
  for (const section of sections) {
    for (const test of section.tests) {
      count[results[test.id]?.result || 'none'] += 1;
      count.all += 1;
    }
  }
  return count;
}

// TESTS2: a test with "you": true needs a person (a real printer, phone or Windows PC, or eyes); the computer does all others.
export const needsYou = (release) => (release?.sections ?? []).some((s) => s.tests.some((test) => test.you === true));

// pick: { version, shop, show, text }; an empty one picks everything. show: a result, 'none' or 'you'. A section without a test left is not there.
export function pickTests(releases, results, { version = '', shop = '', show = '', text = '' }) {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (section, test) => {
    if (show === 'you' ? test.you !== true : show && (results[test.id]?.result || 'none') !== show) return false;
    const all = `${test.id} ${test.name} ${section.title} ${test.steps} ${test.expected}`.toLowerCase();
    return words.every((w) => all.includes(w));
  };
  return releases.filter((r) => !version || r.version === version)
    .map((r) => ({ ...r, sections: r.sections.filter((s) => !shop || s.scope === shop || s.scope === 'both').map((s) => ({ ...s, tests: s.tests.filter((test) => fits(s, test)) })).filter((s) => s.tests.length > 0) }))
    .filter((r) => r.sections.length > 0);
}

// The failed and blocked tests as text, to paste into a chat.
export function failedText(releases, results) {
  const lines = [];
  for (const release of releases) {
    for (const section of release.sections) {
      for (const test of section.tests) {
        const got = results[test.id];
        if (got?.result !== 'Fail' && got?.result !== 'Blocked') continue;
        lines.push([`${test.id} ${got.result}: ${section.title}, ${test.name}`, got.note && `Note: ${got.note}`, `On: ${[got.device, got.version && `v${got.version}`].filter(Boolean).join(', ')}`, `Steps: ${test.steps}`, `Expected: ${test.expected}`].filter(Boolean).join('\n'));
      }
    }
  }
  return lines.join('\n\n');
}

// The same form as the file of the old page, so that both can read it.
export const fileOf = (results) => ({
  file: 'POS-manual-tests',
  saved: new Date().toISOString(),
  results: Object.fromEntries(Object.values(results).filter((r) => r.result || r.note).map((r) => [r.id, { result: r.result, notes: r.note ?? '', by: r.by, device: r.device, version: r.version, at: r.at }])),
});
