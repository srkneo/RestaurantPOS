// HELP2: measures a model for the AI helper of the shop PC, before it is released. It sends the new questions of questions.json the
// same way as the shop PC does (same search, same titles, same grammar) and prints right, wrong, none and seconds, per language.
//
//   1. Put llama.cpp for Windows (the CPU zip, unpacked) and the model (.gguf) in a folder, for example C:\help-ai
//   2. In the repo:  cd ClientApp\ClientApp ; npm ci ; cd ..\..
//   3. node windows\tools\help-ai-test\help-ai-test.mjs --folder C:\help-ai
//
//   --model <file>    another model in the folder (else the one of help-ai.json, or the only .gguf that is there)
//   --titles <20>     how many titles the model gets (else "titles" of help-ai.json); more titles are slower and find more
//   --threads <n>     as many as a shop's PC has (else half of this PC's processor, as the shop PC does)
//   --amazon <model>  measures a model of the website instead (Amazon Bedrock, Mumbai) with the AWS command line of this PC, which has to
//                     be signed in; 240 questions cost about 1 cent. No folder is needed. Example: --amazon google.gemma-3-4b-it
//   --show            prints every question that was not right
//   --file-info       prints bytes and SHA-256 of the program zip and the model, for help-ai.json, and stops
//
// Goal before "released": true: 95 of 100 right, and none for every question about something else. Else a bigger model or more words
// in the answers, not a lower goal. Never put the questions of questions.json into the answers: then they measure nothing.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer as listen } from 'node:net';
import { createRequire } from 'node:module';
import { constants, cpus, setPriority } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { grammarOf, promptOf } from './prompt.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, '..', '..', '..', 'ClientApp', 'ClientApp');
const settings = JSON.parse(readFileSync(resolve(here, '..', '..', '..', 'Modules', 'Platform', 'help-ai.json'), 'utf8'));
const option = (name) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? null : process.argv[at + 1] ?? ''; };
const has = (name) => process.argv.includes(`--${name}`);
const fail = (text) => { console.error(text); process.exit(1); };

const amazon = option('amazon');
const folder = amazon ? here : option('folder') ?? fail('Say where the program and the model are: --folder C:\\help-ai');
if (!existsSync(folder)) fail(`There is no folder ${folder}`);
const files = readdirSync(folder, { recursive: true }).map((f) => join(folder, f));
const models = files.filter((f) => f.endsWith('.gguf'));
const wanted = option('model') ?? settings.model.file;
const model = amazon ?? models.find((f) => basename(f) === basename(wanted)) ?? (option('model') === null && models.length === 1 ? models[0] : fail(`No model ${wanted} in ${folder}`));

if (has('file-info')) {
  for (const file of [...files.filter((f) => f.endsWith('.zip')), model]) {
    const hash = createHash('sha256');
    for await (const part of createReadStream(file)) hash.update(part);
    console.log(`${basename(file)}\n  "bytes": ${statSync(file).size},\n  "sha256": "${hash.digest('hex')}"`);
  }
  process.exit(0);
}

const program = amazon ? null : files.find((f) => [settings.start, 'llama-server'].includes(basename(f))) ?? fail(`No ${settings.start} in ${folder}. Unpack the llama.cpp zip there.`);
const titles = Number(option('titles') ?? settings.titles);
const threads = Number(option('threads') ?? Math.min(8, Math.max(1, Math.floor(cpus().length / 2))));

// The search and the answers of the app itself, loaded with the app's own Vite.
const vite = await import(pathToFileURL(createRequire(join(client, 'package.json')).resolve('vite')).href);
const app = await vite.createServer({ root: client, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
globalThis.fetch = ((real) => (url, init) => (String(url).startsWith('/') ? Promise.resolve({ ok: false }) : real(url, init)))(globalThis.fetch);
const load = (file) => app.ssrLoadModule(`/src/help/${file}`);
const [{ loadHelp }, { choicesFor }, { maySee }, { ASKS }] = [await load('helpData.js'), await load('helpAi.js'), await load('helpRules.js'), await load('helpAsks.js')];
const help = await loadHelp();
const { questions, nothing } = JSON.parse(readFileSync(join(here, 'questions.json'), 'utf8'));

// An owner with every feature, so that no answer is missing for another reason.
const FOOD = 'tables kitchen-screen stock loyalty tokens offers due tips expenses shifts recipes credit-notes combos sell-by-weight reservations qr-ordering feedback advance-orders'.split(' ');
const PEOPLE = {
  food: { keys: FOOD, pc: false, path: '/orders' },
  grocery: { keys: ['retail'], pc: false, path: '/retail/pos' },
  'shop-pc': { keys: FOOD, pc: true, path: '/orders' },
};
const mayOf = (who) => { const p = { roles: ['admin'], ...PEOPLE[who], has: (k) => PEOPLE[who].keys.includes(k) }; return (a) => maySee(a, p); };
const options = new Map(ASKS.map((a) => [a.id, a.options.map((o) => o.id)]));
// Right: one of the answers, or a question back that leads to it.
const isRight = (id, answers) => answers.includes(id) || (options.get(id) ?? []).some((o) => answers.includes(o));

const close = async (code, running) => { running?.kill(); await app.close(); process.exit(code); };

// The model on this PC, as the shop PC starts it.
async function startModel() {
  const port = await new Promise((done) => { const s = listen().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => done(p)); }); });
  const key = randomBytes(16).toString('hex');
  const running = spawn(program, ['--model', model, '--host', '127.0.0.1', '--port', String(port), '--threads', String(threads), ...settings.arguments], { stdio: 'ignore', env: { ...process.env, LLAMA_API_KEY: key } });
  running.on('error', (e) => fail(`The program does not start: ${e.message}`));
  process.on('SIGINT', () => close(1, running));
  try { setPriority(running.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* measured with normal priority then */ }

  const started = Date.now();
  for (;;) {
    if (running.exitCode !== null || Date.now() - started > 180_000) { console.error('The model did not start.'); await close(1, running); }
    const ok = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false);
    if (ok) break;
    await new Promise((r) => { setTimeout(r, 250); });
  }
  console.log(`${basename(model)}, ${titles} titles, ${threads} threads; started in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const send = async (text, choices) => {
    const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        messages: [{ role: 'system', content: settings.instructions }, { role: 'user', content: promptOf(text, choices) }],
        grammar: grammarOf(choices), temperature: 0, max_tokens: 30, cache_prompt: true, chat_template_kwargs: { enable_thinking: false },
      }),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return (await res.json()).choices[0].message.content;
  };
  return { send, stop: (code) => close(code, running) };
}

// Amazon Bedrock has no grammar: what is not exactly one id counts as none, as on the server.
function amazonModel() {
  const send = async (text, choices) => {
    const input = { modelId: amazon, system: [{ text: settings.instructions }], messages: [{ role: 'user', content: [{ text: promptOf(text, choices) }] }], inferenceConfig: { maxTokens: 30, temperature: 0 } };
    const said = spawnSync('aws', ['bedrock-runtime', 'converse', '--region', 'ap-south-1', '--output', 'json', '--cli-input-json', JSON.stringify(input)], { encoding: 'utf8' });
    if (said.status !== 0) throw new Error(said.stderr || String(said.error));
    return JSON.parse(said.stdout).output.message.content.map((c) => c.text ?? '').join('');
  };
  return { send, stop: (code) => close(code) };
}

const { send, stop } = amazon ? amazonModel() : await startModel();

async function ask(text, who) {
  const choices = choicesFor(help, text, { may: mayOf(who), titles });
  if (choices.length === 0) return { id: null, seconds: 0, choices };
  const from = performance.now();
  const said = (await send(text, choices)).trim();
  return { id: choices.some((c) => c.id === said) ? said : null, seconds: (performance.now() - from) / 1000, choices };
}

const rows = new Map();
const bad = [];
const count = (name, what, seconds) => {
  const row = rows.get(name) ?? { right: 0, back: 0, wrong: 0, none: 0, notInList: 0, times: [] };
  row[what] += 1;
  row.times.push(seconds);
  rows.set(name, row);
  return row;
};
for (const q of questions) {
  const { id, seconds, choices } = await ask(q.text, q.who);
  const right = id !== null && isRight(id, q.answers);
  const row = count(q.lang, right ? (options.has(id) ? 'back' : 'right') : id === null ? 'none' : 'wrong', seconds);
  if (right) continue;
  const inList = choices.some((c) => q.answers.includes(c.id));
  if (!inList) row.notInList += 1;
  bad.push(`${q.lang} | ${q.text} | wanted ${q.answers.join(' ')} | got ${id ?? 'none'}${inList ? '' : ' | the right answer was not among the titles'}`);
}
for (const text of nothing) {
  const { id, seconds } = await ask(text, 'food');
  count('something else', id === null ? 'right' : 'wrong', seconds);
  if (id !== null) bad.push(`something else | ${text} | got ${id}`);
}
if (has('show')) console.log(bad.join('\n'));
const line = (cells) => console.log(cells.map((c, n) => String(c).padEnd(n === 0 ? 16 : 11)).join(''));
line(['', 'questions', 'right', 'asks back', 'wrong', 'none', 'not listed', 'seconds', 'slowest']);
const sum = { right: 0, all: 0 };
for (const [name, r] of rows) {
  const all = r.times.length;
  if (name !== 'something else') { sum.right += r.right + r.back; sum.all += all; }
  line([name, all, r.right, r.back, r.wrong, r.none, r.notInList, (r.times.reduce((a, b) => a + b, 0) / all).toFixed(1), Math.max(...r.times).toFixed(1)]);
}
const other = rows.get('something else');
console.log(`Right or asked back: ${(sum.right * 100 / sum.all).toFixed(1)} of 100 (goal 95). Something else: ${other.wrong} of ${other.times.length} got an answer (goal 0).`);
await stop(0);
