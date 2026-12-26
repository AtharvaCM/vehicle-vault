export type SqlValue = string | number | null;

/**
 * The part of expo-sqlite's database the store uses, as an interface so tests
 * run the same SQL on Node's own SQLite.
 */
export interface SqlDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: SqlValue[]): Promise<unknown>;
  getAllAsync<Row>(sql: string, params: SqlValue[]): Promise<Row[]>;
  getFirstAsync<Row>(sql: string, params: SqlValue[]): Promise<Row | null>;
}

/** Applied in order, once each. Add to the end; never edit one that has shipped. */
export const MIGRATIONS = [
  `
  CREATE TABLE vehicles (
    id TEXT PRIMARY KEY NOT NULL,
    data TEXT NOT NULL,
    role TEXT NOT NULL,
    -- Deleted, or no longer shared, but kept while it has fill-ups that were never sent.
    access_lost INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE fuel_logs (
    id TEXT PRIMARY KEY NOT NULL,
    vehicle_id TEXT NOT NULL,
    date TEXT NOT NULL,
    odometer INTEGER NOT NULL,
    quantity REAL NOT NULL,
    price REAL NOT NULL,
    total_cost REAL NOT NULL,
    is_full_tank INTEGER,
    payment_method TEXT,
    location TEXT,
    notes TEXT,
    -- The server's version of the row; null until it has confirmed the create.
    revision INTEGER,
    -- 1 while the server has not been told about the row as it stands here.
    dirty INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    -- 1 once a create has been tried: the server may have it, even with no answer.
    sent INTEGER NOT NULL DEFAULT 0,
    -- Counts local edits, so an answer to an older edit cannot clear a newer one.
    edits INTEGER NOT NULL DEFAULT 0,
    -- Why the server refused it. Not retried until it is edited.
    error TEXT,
    -- The server's version as last seen, kept while there is a local change, to undo it.
    base TEXT,
    -- The server's newer version, when both sides changed and the user has to pick.
    server_copy TEXT
  );
  CREATE INDEX fuel_logs_by_vehicle ON fuel_logs (vehicle_id, date);
  CREATE INDEX fuel_logs_unsent ON fuel_logs (dirty) WHERE dirty = 1;
  CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
  `,
  // Papers and their files. The sync columns mean what they do in fuel_logs.
  `
  CREATE TABLE papers (
    id TEXT PRIMARY KEY NOT NULL,
    vehicle_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    provider TEXT,
    number TEXT,
    start_date TEXT,
    end_date TEXT,
    notes TEXT,
    -- What only this kind of paper has, as JSON.
    details TEXT NOT NULL,
    revision INTEGER,
    dirty INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    sent INTEGER NOT NULL DEFAULT 0,
    edits INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    base TEXT,
    server_copy TEXT
  );
  CREATE INDEX papers_by_vehicle ON papers (vehicle_id);
  -- A file never changes: it is added, and it is deleted.
  CREATE TABLE paper_files (
    id TEXT PRIMARY KEY NOT NULL,
    paper_id TEXT NOT NULL,
    name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    -- 1 while the server has not been told: to upload, or if deleted, to delete.
    dirty INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    -- 1 once an upload has been tried: the server may have it, even with no answer.
    sent INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    -- 1 when its contents are on this phone.
    saved INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX paper_files_by_paper ON paper_files (paper_id);
  -- The feed has gone past the papers that were there before this version. Start it over.
  DELETE FROM meta WHERE key = 'cursor';
  `,
  // Reminders. The sync columns mean what they do in fuel_logs.
  `
  CREATE TABLE reminders (
    id TEXT PRIMARY KEY NOT NULL,
    vehicle_id TEXT NOT NULL,
    title TEXT NOT NULL,
    type TEXT NOT NULL,
    due_date TEXT,
    due_odometer INTEGER,
    notes TEXT,
    repeat_months INTEGER,
    repeat_km INTEGER,
    completed_at TEXT,
    -- The paper whose end date this one is due on.
    follows_paper_id TEXT,
    revision INTEGER,
    dirty INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    sent INTEGER NOT NULL DEFAULT 0,
    edits INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    base TEXT,
    server_copy TEXT
  );
  CREATE INDEX reminders_by_vehicle ON reminders (vehicle_id);
  DELETE FROM meta WHERE key = 'cursor';
  `,
  // Service records. The sync columns mean what they do in fuel_logs.
  `
  CREATE TABLE services (
    id TEXT PRIMARY KEY NOT NULL,
    vehicle_id TEXT NOT NULL,
    category TEXT NOT NULL,
    date TEXT NOT NULL,
    odometer INTEGER NOT NULL,
    total_cost REAL NOT NULL,
    workshop TEXT,
    notes TEXT,
    next_due_date TEXT,
    next_due_odometer INTEGER,
    -- What only the web app can change, as JSON.
    details TEXT NOT NULL,
    revision INTEGER,
    dirty INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    sent INTEGER NOT NULL DEFAULT 0,
    edits INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    base TEXT,
    server_copy TEXT
  );
  CREATE INDEX services_by_vehicle ON services (vehicle_id, date);
  DELETE FROM meta WHERE key = 'cursor';
  `,
  // Files belong to papers and to services alike, so to an "owner", by its id.
  `
  ALTER TABLE paper_files RENAME TO files;
  ALTER TABLE files RENAME COLUMN paper_id TO owner_id;
  DROP INDEX paper_files_by_paper;
  CREATE INDEX files_by_owner ON files (owner_id);
  -- The open reminder a service was logged for, until the server has been told.
  ALTER TABLE services ADD COLUMN reminder_id TEXT;
  -- In kg/m³.
  ALTER TABLE fuel_logs ADD COLUMN density REAL;
  DELETE FROM meta WHERE key = 'cursor';
  `,
  // A reading entered here by itself, until the server has it. The server's own is in `data`.
  `
  ALTER TABLE vehicles ADD COLUMN new_odometer INTEGER;
  `,
];

export async function migrate(db: SqlDatabase): Promise<void> {
  // The widget opens the same file from the background.
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  const from = row?.user_version ?? 0;

  for (let version = from; version < MIGRATIONS.length; version += 1) {
    await db.execAsync(
      `BEGIN IMMEDIATE; ${MIGRATIONS[version]} PRAGMA user_version = ${version + 1}; COMMIT;`,
    );
  }
}
