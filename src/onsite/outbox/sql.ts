/** What a column holds here: text, a number, or nothing. */
export type SqlValue = string | number | null;

export type SqlRow = Record<string, unknown>;

/**
 * The part of a SQLite connection Klima's outbox uses: one statement at a
 * time, synchronously, and a transaction around synchronous work. Synchronous
 * on purpose: nothing else in this JavaScript runtime can run between the read
 * and the write of an `update`, and `BEGIN IMMEDIATE` keeps another connection
 * (a second runtime) out until it commits.
 */
export interface SqlDb {
  execute(sql: string, params?: readonly SqlValue[]): { rows: SqlRow[] };
  /** All of `work` or none of it. A throw rolls back and is thrown again. */
  transaction<T>(work: () => T): T;
}

/** Runs one statement and returns its rows: op-sqlite's `executeSync` on the phone, `node:sqlite` in tests. */
export type RunStatement = (
  sql: string,
  params: readonly SqlValue[],
) => SqlRow[];

enum TransactionStatement {
  /** Takes the write lock at once: two connections never both read, then both write. */
  BEGIN = 'BEGIN IMMEDIATE',
  COMMIT = 'COMMIT',
  ROLLBACK = 'ROLLBACK',
}

/** A promise, or anything that behaves like one. */
export function isThenable(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

/**
 * The same transaction rules over any connection, so the code that runs in the
 * tests (over `node:sqlite`) is the code that runs on the phone (over op-sqlite).
 * A transaction asked for inside another joins it: the outer one decides.
 */
export function sqlDbOver(run: RunStatement): SqlDb {
  let depth = 0;
  return {
    execute: (sql, params = []) => ({ rows: run(sql, params) }),
    transaction<T>(work: () => T): T {
      if (depth > 0) return work();
      run(TransactionStatement.BEGIN, []);
      depth += 1;
      try {
        const result = work();
        // Work that awaits would commit before it finished: half a change, saved.
        if (isThenable(result)) {
          throw new Error(
            'Una transacción no puede esperar: el trabajo debe ser síncrono.',
          );
        }
        run(TransactionStatement.COMMIT, []);
        return result;
      } catch (err) {
        try {
          run(TransactionStatement.ROLLBACK, []);
        } catch {
          // A failed COMMIT may have rolled back already; the first error is the one that counts.
        }
        throw err;
      } finally {
        depth -= 1;
      }
    },
  };
}
