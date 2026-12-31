// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { installPhone } from './install';
import { openTestDb, hasSqlite } from './testDb';

it.skipIf(!hasSqlite)('OFFA20b a link to the user guide opens our website, and says so when there is no internet', async () => {
  const db = await openTestDb();
  const bridge = { query: (sql, params) => JSON.stringify({ rows: db.all(sql, JSON.parse(params)) }), begin: () => '', commit: () => '', rollback: () => '' };
  const page = { fetch: vi.fn(), document, console, crypto, sessionStorage, localStorage, dispatchEvent: vi.fn(), location: { href: 'https://pos.phone/about', origin: 'https://pos.phone', pathname: '/about', assign: vi.fn() } };
  installPhone(page, bridge);
  document.body.innerHTML = '<a href="/api/public/guide/06-stock"><b>Guide</b></a>';
  document.querySelector('b').click();
  expect(page.location.assign).toHaveBeenCalledWith('https://vyompos.in/api/public/guide/06-stock');
  page.navigator = { onLine: false };
  document.querySelector('b').click();
  expect(page.location.assign).toHaveBeenCalledTimes(1);
  expect(page.dispatchEvent.mock.calls.at(-1)[0].detail).toContain('This needs internet.');
});
