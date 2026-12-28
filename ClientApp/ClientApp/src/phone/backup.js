// Everything of the phone in one file, and back again on a new phone (owner, 28 Dec 2026: "export of data which can continue on a new phone").
// Two kinds of file: "move" (the old phone stops selling, bill numbers simply go on) and "backup" (the old phone may be lost and can have made
// bills after it, so the new phone goes on with a new series: INV becomes INVB. The same bill number is never given twice).
import { conflict } from './refuse.js';
import { insert, one, read, save, SCHEMA, TABLES } from './store.js';
import { billing, store } from './shop.js';

export const APP = 'AllInOne POS Offline';
const columnsOf = (table) => TABLES[table].split(/,\s*(?=[a-z_]+ (?:TEXT|INTEGER))/).map((c) => c.trim().split(' ')[0]);

// A sum over the whole text, so a file that was cut off or changed on the way is noticed before anything is written.
function checksum(content) {
  let [a, b] = [1, 0];
  for (let i = 0; i < content.length; i += 1) { a = (a + content.charCodeAt(i)) % 65521; b = (b + a) % 65521; }
  return `${b.toString(16)}-${a.toString(16)}-${content.length}`;
}

const say = (message) => { throw new RangeError(message); };
export const isMoved = (db) => Boolean(read(db, 'moved'));
export const stopIfMoved = (db) => { if (isMoved(db)) conflict('This shop was moved to another phone. New orders and bills are made there.', { code: 'moved' }); };

function summary(db) {
  const last = one(db, 'SELECT number, issued_at FROM bill ORDER BY id DESC LIMIT 1');
  return {
    shop: store(db).restaurantName, items: one(db, 'SELECT COUNT(*) AS n FROM item WHERE deleted = 0').n, bills: one(db, 'SELECT COUNT(*) AS n FROM bill').n,
    lastBill: last?.number ?? null, lastBillAt: last?.issued_at ?? null,
  };
}

export function exportAll(db, now, kind = 'backup') {
  return db.tx(() => {
    if (kind === 'move') stopIfMoved(db);
    const tables = Object.fromEntries(Object.keys(TABLES).map((name) => {
      const columns = columnsOf(name);
      return [name, { columns, rows: db.all(`SELECT ${columns.join(', ')} FROM ${name}`).map((row) => columns.map((c) => row[c])) }];
    }));
    const content = JSON.stringify(tables);
    const file = JSON.stringify({ app: APP, schema: SCHEMA, kind, madeAt: now.toISOString(), ...summary(db), check: checksum(content), tables: content });
    if (kind === 'move') save(db, 'moved', now.toISOString());
    return file;
  });
}

// What is in the file, shown before the import, without the data itself.
export function lookInto(text) {
  let file = null;
  try { file = JSON.parse(text); } catch { say('This file cannot be read. Maybe it was not copied completely.'); }
  if (file?.app !== APP || typeof file.tables !== 'string') say(`This is not a file of ${APP}.`);
  if (file.schema > SCHEMA) say('This file was made by a newer version of the app. Update the app first.');
  if (checksum(file.tables) !== file.check) say('This file is damaged. Make it again on the old phone.');
  return Object.fromEntries(Object.entries(file).filter(([key]) => !['app', 'tables', 'check'].includes(key)));
}

const followingSeries = (series) => (series ? String.fromCharCode(series.charCodeAt(0) + 1) : 'B');

export function importAll(db, text, now) {
  const about = lookInto(text);
  const tables = JSON.parse(JSON.parse(text).tables);
  db.tx(() => {
    if (one(db, 'SELECT COUNT(*) AS n FROM bill').n > 0) say('This phone already has bills of its own, so another shop cannot be put over them.');
    Object.keys(TABLES).forEach((name) => {
      db.run(`DELETE FROM ${name}`);
      const { columns = [], rows = [] } = tables[name] ?? {};
      // Column names come from this app's own list, never from the file.
      const known = columnsOf(name);
      rows.forEach((row) => insert(db, name, Object.fromEntries(columns.map((c, i) => [c, row[i]]).filter(([c]) => known.includes(c)))));
    });
    save(db, 'schema', SCHEMA);
    db.run("DELETE FROM setting WHERE key = 'moved'");
    if (about.kind !== 'move' && about.bills > 0) save(db, 'billing', { ...billing(db), series: followingSeries(billing(db).series) });
    save(db, 'imported', { at: now.toISOString(), kind: about.kind, madeAt: about.madeAt });
  });
  return about;
}
