// SAMEVER1 (owner, 28 Dec 2026): at every release the online version, the Windows app, the Shop PC and both Android apps have the same number.
// The workflow versions.yml runs this when the three release workflows are done. It looks at what a customer really gets: the live website and
// its download list, and the apps attached to the GitHub release. One Telegram message says that all is the same, or which one is behind.
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gapText, look } from './offline-gap.mjs';

export const BUILDS = ['Release', 'Windows release', 'Android release'];
const EDITIONS = ['restaurant', 'grocery'];

// Which run speaks: only the last of the three, and only when none is still busy. Started by hand: always.
export function shouldReport(runs, tag, triggerId) {
  const newest = BUILDS.map((name) => runs.filter((r) => r.workflowName === name && r.headBranch === tag).sort((a, b) => b.databaseId - a.databaseId)[0]).filter(Boolean);
  if (newest.some((r) => r.status !== 'completed')) return false;
  if (!triggerId) return true;
  const last = [...newest].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
  return !last || String(last.databaseId) === String(triggerId);
}

// about, windows, android: the answers of the website (null: no answer or 404). broken: download addresses that did not open. assets: names on the release.
export function compare({ version, about, windows, android, assets, broken = [] }) {
  const behind = [];
  const same = [];
  const waiting = [];
  const check = (name, found) => { if (found === version) same.push(name); else behind.push(`${name}: ${found ?? 'missing'}`); };
  check('Online version', about?.version);
  [['Windows app', false], ['Shop PC', true]].forEach(([name, shop]) => {
    const installers = (windows?.installers ?? []).filter((i) => i.shop === shop);
    const gone = EDITIONS.filter((e) => !installers.some((i) => i.edition === e && !broken.includes(i.url)));
    if (gone.length === EDITIONS.length) check(name, null);
    else if (gone.length > 0) behind.push(`${name}: the installer for ${gone[0]} is missing`);
    else check(name, windows.version);
  });
  const signed = assets.includes(`allinone-pos-${version}.apk`);
  [['Android online', `allinone-pos-${version}`], ['Android offline', `allinone-pos-offline-${version}`]].forEach(([name, file]) => {
    if (assets.includes(`${file}.apk`)) same.push(name);
    else if (!signed && assets.includes(`${file}-debug.apk`)) waiting.push(name);
    else behind.push(`${name}: missing`);
  });
  if (signed && android?.version !== version) {
    same.splice(same.indexOf('Android online'), 1);
    behind.push(`Android online on the website: ${android?.version ?? 'missing'}`);
  }
  return { behind, same, waiting };
}

export function message(version, { behind, same, waiting }) {
  const wait = waiting.length > 0 ? `\nBuilt, but waits for the signing key: ${waiting.join(', ')}.` : '';
  if (behind.length === 0) return `✅ ${version} is the same everywhere: ${same.join(', ')}.${wait}`;
  return `⚠️ Not everything is at ${version}:\n${behind.map((b) => `- ${b}`).join('\n')}\nAt ${version}: ${same.join(', ') || 'nothing'}.${wait}\nLook at GitHub, Actions.`;
}

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
// null for "not there" (404) and for a site that does not answer three times.
async function read(url, method = 'GET') {
  for (let i = 0; i < 3; i += 1) {
    try {
      const res = await fetch(url, { method, signal: AbortSignal.timeout(20000) });
      if (res.ok) return method === 'GET' ? await res.json() : true;
      if (res.status === 404) return null;
    } catch { /* once more */ }
    await pause(10000);
  }
  return null;
}

async function main({ SITE_URL, REPO, TRIGGER_ID, TG_TOKEN, TG_CHAT }) {
  if (!SITE_URL) return console.log('SITE_URL is not set yet; nothing to check.');
  const gh = (...args) => JSON.parse(execFileSync('gh', [...args, '-R', REPO], { encoding: 'utf8' }));
  const release = gh('release', 'view', '--json', 'tagName,assets');
  const version = release.tagName.slice(1);
  const runs = gh('run', 'list', '--branch', release.tagName, '--limit', '30', '--json', 'databaseId,workflowName,headBranch,status,updatedAt');
  if (!shouldReport(runs, release.tagName, TRIGGER_ID)) return console.log(`Not the last one of ${release.tagName}; another run reports.`);
  const site = SITE_URL.replace(/\/+$/, '');
  const [about, windows, android] = await Promise.all(['about', 'app/windows', 'app/android'].map((path) => read(`${site}/api/${path}`)));
  const urls = (windows?.installers ?? []).map((i) => i.url);
  const opens = await Promise.all(urls.map((url) => read(new URL(url, site), 'HEAD')));
  const result = compare({ version, about, windows, android, assets: release.assets.map((a) => a.name), broken: urls.filter((_, i) => !opens[i]) });
  const text = message(version, result) + gapText(look(fileURLToPath(new URL('..', import.meta.url))));
  console.log(text);
  if (TG_TOKEN && TG_CHAT) {
    const sent = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, { method: 'POST', body: new URLSearchParams({ chat_id: TG_CHAT, text }) });
    if (!sent.ok) console.log('::warning::The Telegram message was not sent.');
  }
  if (result.behind.length > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.env);
