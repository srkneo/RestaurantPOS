import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// HELP1, only for the tests: reads the code and the user guide and lists everything a person can ask about. helpCoverage.test.js
// compares these lists with help-coverage.json, so a new page, setting, guide part or red message needs an answer or a reason.
const REPO = join(process.cwd(), '..', '..');
const SRC = join(process.cwd(), 'src');
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const unique = (list) => [...new Set(list)];

function filesOf(folder, wanted, skip = () => false) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (skip(name)) return [];
    if (statSync(path).isDirectory()) return filesOf(path, wanted, skip);
    return wanted(name) ? [path] : [];
  }).sort();
}
const isCode = (name) => /\.jsx?$/.test(name) && !name.includes('.test.');

// 1. Every page: the addresses in AppRouter.jsx and in the module registry.
export function pages() {
  const router = read(join(SRC, 'AppRouter.jsx'));
  const modules = filesOf(join(SRC, 'modules'), isCode).map(read).join('\n');
  return unique([...router.matchAll(/<Route path="(\/[^"]*)"/g), ...modules.matchAll(/path: '(\/[^']*)'/g)].map((m) => m[1]));
}

// 2. Every setting: the label of each box on the Admin pages, the grocery settings and the loyalty settings (its text key).
const SETTINGS = [/^admin\/(?!Platform|ShopLicences)/, /^retail\/Retail(Shifts|ScaleSettings)/, /^components\/Customers?Page/, /^licence\//];
export function settings() {
  const files = filesOf(SRC, isCode).filter((f) => SETTINGS.some((s) => s.test(relative(SRC, f).replaceAll('\\', '/'))));
  return unique(files.flatMap((f) => {
    const code = read(f);
    const labels = [...code.matchAll(/<label\b[\s\S]*?<\/label>/g)].map((m) => m[0]);
    return [...code.matchAll(/\blabel=\{t\('([^']+)'/g), ...labels.flatMap((l) => [...l.matchAll(/\bt\('([^']+)'/g)])].map((m) => m[1]);
  }));
}

// 3. Every heading, every question in bold and every line that starts in bold on the "Common questions" page, of the guide pages that the app shows (UserGuide.Pages): "file: heading".
export function guideParts() {
  const code = read(join(REPO, 'Modules', 'Platform', 'UserGuide.cs'));
  return [...code.matchAll(/new GuidePage\("([^"]+)"/g)].map((m) => m[1]).flatMap((file) => {
    const path = join(REPO, 'docs', 'user-guide', file);
    if (!existsSync(path)) return [];
    const text = read(path);
    const parts = [...text.matchAll(/^#{1,4} +(.+?) *$/gm), ...text.matchAll(/\*\*([^*\n]{4,120}\?)\*\*/g),
      ...(file.startsWith('12-') ? text.matchAll(/^\*\*([^*\n]+)\*\*/gm) : [])].map((m) => m[1]);
    return unique(parts).map((p) => `${file.replace('.md', '')}: ${p}`);
  });
}

// 4. Every red message: the texts of the screens that go into an error, and the refusals of the server.
export function screenMessages() {
  return unique(filesOf(SRC, isCode).flatMap((f) => {
    const code = read(f);
    return [...code.matchAll(/\bset\w*(?:Error|Problem)\(([^;\n]*)/g), ...code.matchAll(/\bshowToast\(([^;\n]*'(?:error|danger|warning)'[^;\n]*)/g), ...code.matchAll(/role="alert"[^<]*/g)]
      .flatMap((m) => [...m[0].matchAll(/\bt\('([^']+)'/g)].map((k) => k[1]));
  }));
}

const REFUSAL = /(?:Exception\(|message = |Message = |Refuse\w*\(|Error\(|Problem\(|BadRequest\(|Conflict\(|(?:Message|Rule|Error|Hint|Refused|Missing|Problem|Note|Text) = |=> |\? |: |return |\?\? )\$?"((?:[^"\\]|\\.)*)"/g;
export function serverMessages() {
  const skip = (name) => ['bin', 'obj', 'Migrations', 'node_modules', 'ClientApp'].includes(name);
  const files = ['Modules', 'Shared', 'Services'].flatMap((d) => filesOf(join(REPO, d), (n) => n.endsWith('.cs'), skip));
  return unique(files.flatMap((f) => read(f).split('\n').filter((l) => !/^\s*(\/\/|\/\/\/|\*)/.test(l) && !/logger|\.Log\w+\(|WithSummary|WithDescription/.test(l))
    .flatMap((l) => [...l.matchAll(REFUSAL)].map((m) => m[1]).filter((t) => / /.test(t) && /^[A-Z{]/.test(t) && /[.!?]$/.test(t) && t.length > 12))));
}

// 5. Every part of the manual test plans.
export function manualParts() {
  return ['manual-test-plan.md', 'grocery-manual-test-plan.md'].flatMap((file) => {
    const path = join(REPO, 'docs', file);
    return existsSync(path) ? unique([...read(path).matchAll(/^#{2,4} +(.+?) *$/gm)].map((m) => `${file.replace('.md', '')}: ${m[1]}`)) : [];
  });
}
