// OFFA4: the backup and the move to a new phone (owner, 28 Dec 2026: "export of data which can continue on a new phone"). Android makes and reads
// the file (ShopFiles.kt, ShopFile.kt), because a big shop does not go through the page. Here are the rules for the bill numbers:
// "move": the old phone stops selling, and the new one simply goes on with the next number. "backup": the old phone is lost and can have made
// bills after it, so the new one goes on with a new series: INV becomes INVB. The same bill number is never given twice.
import { conflict } from './refuse.js';
import { one, read, save } from './store.js';
import { billing } from './shop.js';

export const isMoved = (db) => Boolean(read(db, 'moved'));
export const stopIfMoved = (db) => { if (isMoved(db)) conflict('This shop was moved to another phone. New orders and bills are made there.', { code: 'moved' }); };

const followingSeries = (series) => (series ? String.fromCharCode(series.charCodeAt(0) + 1) : 'B');
const hasBills = (db) => one(db, 'SELECT COUNT(*) AS n FROM bill').n > 0;
const newSeries = (db) => { if (hasBills(db)) save(db, 'billing', { ...billing(db), series: followingSeries(billing(db).series) }); };

// The file for the new phone is made: nothing more is sold here.
export function markMoved(db, now) {
  if (!isMoved(db)) save(db, 'moved', now.toISOString());
}

// The owner stays with this phone after all. The other one can have started, so the numbers here go on in a new series.
export function sellHereAgain(db) {
  if (!isMoved(db)) return;
  db.run("DELETE FROM setting WHERE key = 'moved'");
  newSeries(db);
}

// Android put the shop from a file in place and left the word "importing" in it. Done at the start of the engine, so it is never left out.
export function finishImport(db, now) {
  const file = read(db, 'importing');
  if (!file) return;
  db.run("DELETE FROM setting WHERE key IN ('importing', 'moved', 'kitchen')");
  if (file.kind !== 'move') newSeries(db);
  save(db, 'imported', { ...file, at: now.toISOString() });
}

// Asked for by the line on top of the pages: how much would be lost. Nobody is asked on the first day.
export function backupNeeds(db) {
  return { moved: isMoved(db), bills: one(db, 'SELECT COUNT(*) AS n FROM bill').n, setUpAt: read(db, 'set-up')?.at ?? null };
}
