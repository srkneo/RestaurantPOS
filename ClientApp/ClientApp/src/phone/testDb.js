// The tests' own SQLite (built into Node), behind the same small adapter as the phone's.
// An older Node on somebody's PC has no SQLite; those tests are then skipped there, GitHub always runs them.
export const hasSqlite = await import('node:sqlite').then(() => true, () => false);

export async function openTestDb() {
  const { DatabaseSync } = await import('node:sqlite');
  const sqlite = new DatabaseSync(':memory:');
  let depth = 0;
  return {
    all: (sql, params = []) => sqlite.prepare(sql).all(...params),
    run: (sql, params = []) => { sqlite.prepare(sql).run(...params); },
    tx(work) {
      if (depth) return work();
      sqlite.exec('BEGIN IMMEDIATE');
      depth = 1;
      try { const result = work(); sqlite.exec('COMMIT'); return result; } catch (error) { sqlite.exec('ROLLBACK'); throw error; } finally { depth = 0; }
    },
  };
}
