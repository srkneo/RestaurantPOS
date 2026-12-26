import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// HELP1: the answers are a file of their own that is loaded when Help is opened, and the service worker saves that file with
// the others, so Help works without internet. This runs the real sw.js with a small cache in memory.
const read = (...path) => readFileSync(join(process.cwd(), ...path), 'utf8');

function worker(files) {
  const saved = new Map();
  const cache = {
    match: async (key) => saved.get(key.url ?? key)?.clone(),
    put: async (key, response) => { saved.set(key.url ?? key, response); },
    keys: async () => [...saved.keys()].map((url) => ({ url: new URL(url, 'https://pos.test').href })),
    delete: async (request) => saved.delete(new URL(request.url).pathname),
  };
  const events = {};
  const self = { addEventListener: (name, run) => { events[name] = run; }, skipWaiting: async () => {}, location: { origin: 'https://pos.test' }, clients: { claim: async () => {} } };
  const fetchFile = async (path) => (files[path] === undefined ? new Response('', { status: 404 }) : new Response(files[path]));
  new Function('self', 'caches', 'fetch', read('public', 'sw.js'))(self, { open: async () => cache, match: cache.match, keys: async () => [] }, fetchFile);
  return { events, saved };
}

describe('HELP1 without internet', () => {
  it('saves the file with the answers when the POS is opened', async () => {
    const { events, saved } = worker({
      '/': '<script type="module" src="/assets/index-aa.js"></script>',
      '/assets/index-aa.js': 'const open=()=>import("./answers-bb.js")',
      '/assets/answers-bb.js': 'export const ANSWERS=[]',
    });
    let done;
    events.install({ waitUntil: (work) => { done = work; } });
    await done;
    expect([...saved.keys()]).toEqual(expect.arrayContaining(['/', '/assets/index-aa.js', '/assets/answers-bb.js']));
  });

  it('loads the answers only when Help is opened', () => {
    expect(read('src', 'help', 'helpData.js')).toMatch(/import\('\.\/answers\/index\.js'\)/);
    for (const file of ['HelpBox.jsx', 'HelpPanel.jsx', 'helpData.js', 'helpSearch.js', 'helpRules.js', 'helpSteps.js', 'helpMessage.js']) {
      expect(read('src', 'help', file)).not.toMatch(/from '\.\/(answers|help-coverage)/);
    }
  });
});
