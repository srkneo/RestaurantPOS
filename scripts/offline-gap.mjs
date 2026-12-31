// PARITY1 (owner, 29 Dec 2026): the offline Android app gets every feature of the online version. This lists what the screens use and the phone does not
// answer, and for which src/phone/parity.json has no decision yet. It never stops a build: check-versions.mjs puts the list in the release message.
import fs from 'node:fs';
import path from 'node:path';

// `/api/orders/${id}/merge` and '/api/orders/{id}/merge' become /api/orders/:n/merge.
export const addressesIn = (code) => [...code.matchAll(/\/api\/(?:\$?\{[^}]*\}|[\w./-])*/g)]
  .map((m) => m[0].replace(/\/\$?\{[^}]*\}/g, '/:n').replace(/\$?\{[^}]*\}.*$/, '').replace(/[./]+$/, '')).filter((a) => a !== '/api');

export const planOf = (parity, address) => Object.entries({ ...parity.later, ...parity.never })
  .filter(([start]) => address.startsWith(start)).sort((a, b) => b[0].length - a[0].length)[0]?.[1] ?? null;

export function undecided({ used, answered, parity }) {
  const done = [...answered];
  return [...new Set(used)].filter((a) => !done.includes(a) && planOf(parity, a) === null && !done.some((d) => d.startsWith(`${a}/`))).sort();
}

function screens(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) return ['phone', 'catalog', 'test'].includes(e.name) ? [] : screens(file);
    return /\.jsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [file] : [];
  });
}

export function look(root) {
  const src = path.join(root, 'ClientApp/ClientApp/src');
  const engine = ['engine.js', 'grocery/routes.js'].map((f) => fs.readFileSync(path.join(src, 'phone', f), 'utf8')).join('\n').replaceAll(':code', ':n');
  const parity = JSON.parse(fs.readFileSync(path.join(src, 'phone/parity.json'), 'utf8'));
  const onPhone = [...(/const capabilities = \[([^\]]*)\]/.exec(engine)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const server = fs.readFileSync(path.join(root, 'Modules/Platform/Capabilities.cs'), 'utf8');
  return {
    parity, answered: [...engine.matchAll(/\['(?:GET|POST|PUT|DELETE)', '([^']+)'/g)].map((m) => m[1]),
    used: screens(src).flatMap((file) => addressesIn(fs.readFileSync(file, 'utf8'))),
    features: [...server.matchAll(/public const string \w+ = "([a-z-]+)";/g)].map((m) => m[1]).filter((f) => f !== 'kitchen-screen' && !onPhone.includes(f) && !(f in parity.features)),
  };
}

// What to say after a release, or nothing.
export function gapText(found) {
  const gaps = [...found.features, ...undecided(found)];
  return gaps.length === 0 ? '' : `\nNew online and not decided for the offline Android app: ${gaps.slice(0, 8).join(', ')}${gaps.length > 8 ? ` and ${gaps.length - 8} more` : ''}.`;
}
