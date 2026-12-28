// The phone's own SQLite. The Android app gives the page window.AioDb (only the offline app has it): text in, text out, one call after the other.
// query(sql, params) -> {"rows": [...]} or {"error": "..."}; begin(), commit(), rollback() -> "" or an error text.
export function phoneDb(bridge) {
  const ask = (sql, params) => {
    const answer = JSON.parse(bridge.query(sql, JSON.stringify(params)));
    if (answer.error) throw new Error(answer.error);
    return answer.rows ?? [];
  };
  const step = (name) => { const error = bridge[name](); if (error) throw new Error(error); };
  let open = false;
  return {
    all: (sql, params = []) => ask(sql, params),
    run: (sql, params = []) => { ask(sql, params); },
    tx(work) {
      if (open) return work();
      step('begin');
      open = true;
      try {
        const result = work();
        step('commit');
        return result;
      } catch (error) {
        try { step('rollback'); } catch { /* the first error says what went wrong */ }
        throw error;
      } finally {
        open = false;
      }
    },
  };
}
