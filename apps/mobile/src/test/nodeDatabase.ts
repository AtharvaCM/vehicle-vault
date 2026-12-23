import { DatabaseSync } from 'node:sqlite';

import type { SqlDatabase, SqlValue } from '../lib/db/database';

/** Node's SQLite behind the app's interface: the store's real SQL, with no phone. */
export function openNodeDatabase(path = ':memory:'): SqlDatabase {
  const db = new DatabaseSync(path);
  return {
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, params: SqlValue[]) => db.prepare(sql).run(...params),
    getAllAsync: async <Row>(sql: string, params: SqlValue[]) =>
      db.prepare(sql).all(...params) as Row[],
    getFirstAsync: async <Row>(sql: string, params: SqlValue[]) =>
      (db.prepare(sql).get(...params) as Row | undefined) ?? null,
  };
}
