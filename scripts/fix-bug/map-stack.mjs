import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');
const require = createRequire(resolve(repoRoot, 'ClientApp/ClientApp/package.json'));
const { SourceMapConsumer } = require('source-map');

function normalizeSource(raw) {
  let s = String(raw || '').replace(/\\/g, '/');
  s = s.replace(/^webpack:\/\/\/?/, '').replace(/^vite:\/\/\/?/, '');
  while (s.startsWith('./') || s.startsWith('../')) {
    if (s.startsWith('./')) s = s.slice(2);
    else s = s.slice(3);
  }
  const q = s.indexOf('?');
  if (q >= 0) s = s.slice(0, q);
  if (!s || s.startsWith('\0') || s.includes('node_modules/') || s.startsWith('vite/')) return null;

  const clientIdx = s.indexOf('ClientApp/ClientApp/');
  if (clientIdx >= 0) return s.slice(clientIdx);

  const srcIdx = s.indexOf('/src/');
  if (srcIdx >= 0) return `ClientApp/ClientApp${s.slice(srcIdx)}`;
  if (s.startsWith('src/')) return `ClientApp/ClientApp/${s}`;
  if (s.startsWith('/')) s = s.slice(1);
  return `ClientApp/ClientApp/${s}`;
}

function parseJsFrame(line) {
  const trimmed = line.trim();
  let m = trimmed.match(/^at\s+(?:async\s+)?(.+?)\s+\((.+):(\d+):(\d+)\)$/);
  if (m) return { fn: m[1], url: m[2], line: Number(m[3]), col: Number(m[4]) };

  m = trimmed.match(/^at\s+(\S+):(\d+):(\d+)$/);
  if (m) return { fn: null, url: m[1], line: Number(m[2]), col: Number(m[3]) };

  m = trimmed.match(/^([^@\s]*)@(\S+):(\d+):(\d+)$/);
  if (m) return { fn: m[1] || null, url: m[2], line: Number(m[3]), col: Number(m[4]) };

  return null;
}

function findMapFile(mapsDir, assetUrl) {
  const cleanUrl = assetUrl.split('?')[0].split('#')[0];
  const file = basename(cleanUrl);
  if (!file) return null;
  const direct = join(mapsDir, `${file}.map`);
  if (existsSync(direct)) return direct;
  const assets = join(mapsDir, 'assets', `${file}.map`);
  if (existsSync(assets)) return assets;
  return null;
}

async function main() {
  const [, , mapsDir, stackFile] = process.argv;
  if (!mapsDir || !stackFile) {
    console.error('Usage: node map-stack.mjs <mapsDir> <stackFile>');
    process.exit(1);
  }
  const lines = readFileSync(stackFile, 'utf8').split(/\r?\n/);
  const consumers = new Map();

  try {
    for (const line of lines) {
      const frame = parseJsFrame(line);
      if (!frame) continue;
      if (frame.url.includes('extension://') || frame.url.includes('node_modules/')) continue;

      const mapPath = findMapFile(mapsDir, frame.url);
      if (!mapPath) continue;

      let consumer = consumers.get(mapPath);
      if (!consumer) {
        const raw = JSON.parse(readFileSync(mapPath, 'utf8'));
        consumer = await new SourceMapConsumer(raw);
        consumers.set(mapPath, consumer);
      }

      const pos = consumer.originalPositionFor({
        line: Math.max(1, frame.line),
        column: Math.max(0, frame.col - 1),
      });
      if (!pos || !pos.source || !pos.line) continue;

      const repoPath = normalizeSource(pos.source);
      if (!repoPath) continue;

      const method = pos.name || frame.fn || '';
      console.log(method ? `${repoPath}:${pos.line} ${method}` : `${repoPath}:${pos.line}`);
    }
  } finally {
    for (const c of consumers.values()) {
      if (typeof c.destroy === 'function') c.destroy();
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
