// The tests' own SQLite (built into Node), behind the same small adapter as the phone's.
// An older Node on somebody's PC has no SQLite; those tests are then skipped there, GitHub always runs them. Not an import: the tests with a
// page (jsdom) can not import what belongs to Node.
export const nodeSqlite = globalThis.process?.getBuiltinModule?.('node:sqlite') ?? null;
export const hasSqlite = Boolean(nodeSqlite);

export async function openTestDb() {
  const { DatabaseSync } = nodeSqlite;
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
