// op-sqlite for Jest: only the part the app's own code uses — `open`, then
// `executeSync` and `close` — over node:sqlite, so SQL, constraints and
// rollbacks are SQLite's own. One in-memory database per name for the whole
// test file, as one file per name on the phone. Anything else of op-sqlite
// (async execute, its own transaction helper, reactive queries) is not here on
// purpose: the code under test must not reach for it. Tests that need a real
// file (WAL, two connections) mock `open` themselves.
const { DatabaseSync } = require('node:sqlite');

const databases = new Map();

function open({ name }) {
  if (!databases.has(name)) databases.set(name, new DatabaseSync(':memory:'));
  const raw = databases.get(name);
  let closed = false;
  return {
    executeSync(sql, params = []) {
      if (closed) throw new Error(`${name} is closed.`);
      const rows = raw
        .prepare(sql)
        .all(...params)
        .map(row => ({ ...row }));
      return { rows, rowsAffected: 0 };
    },
    close() {
      closed = true;
    },
  };
}

module.exports = { open };
