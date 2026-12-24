import type { SqlDatabase, SqlValue } from './database';

/** A record as the server has it: what the user entered, and its version. */
export type ServerRecord<Entry> = Entry & { id: string; vehicleId: string; revision: number };

/** A record as this phone has it. */
export type LocalRecord<Entry> = Entry & {
  id: string;
  vehicleId: string;
  revision: number | null;
  /** Saved here, not yet on the server. */
  isUnsent: boolean;
  /** Why the server refused it, if it did. */
  error: string | null;
  /** The server's version, when it changed there and here. */
  serverCopy: ServerRecord<Entry> | null;
  /** There is an earlier version, one the server has, to go back to. */
  canUndo: boolean;
};

/** One local change to send, with what is needed to tell if it is still current. */
export type PendingChange<Entry> = {
  id: string;
  vehicleId: string;
  entry: Entry;
  revision: number | null;
  isDeleted: boolean;
  edits: number;
};

/** The columns every synced table has, whatever it holds. `database.ts` says what each means. */
export type SyncColumns = {
  id: string;
  vehicle_id: string;
  revision: number | null;
  dirty: number;
  deleted: number;
  sent: number;
  edits: number;
  error: string | null;
  base: string | null;
  server_copy: string | null;
};

export type TableShape<Entry, Row extends SyncColumns> = {
  table: string;
  /** The columns that hold the entry, in the order `params` gives their values. */
  columns: string[];
  params: (entry: Entry) => SqlValue[];
  entryOf: (row: Row) => Entry;
  /** Whether two versions say the same thing, however they are written. */
  isSame: (a: Entry, b: Entry) => boolean;
  /** SQL for clean rows to keep although their vehicle is lost. */
  keepWhenLost?: string;
};

export type Lock = <T>(work: () => Promise<T>) => Promise<T>;

export const ACCESS_LOST = 'This vehicle was deleted, or is no longer shared with you.';

/**
 * Records the user can change with no signal, and what the server knows of each.
 * The public methods take the store's write lock; those under "inside a write"
 * are for a caller that already holds it.
 */
export class SyncedTable<Entry, Row extends SyncColumns = SyncColumns> {
  private readonly names: string;
  private readonly marks: string;
  private readonly assignments: string;

  constructor(
    private readonly db: SqlDatabase,
    private readonly lock: Lock,
    private readonly shape: TableShape<Entry, Row>,
    /** Run inside the write that removed a row for good. */
    private readonly onRemoved: (id: string) => Promise<void> = async () => undefined,
  ) {
    this.names = shape.columns.join(', ');
    this.marks = shape.columns.map(() => '?').join(', ');
    this.assignments = shape.columns.map((column) => `${column} = ?`).join(', ');
  }

  // --- What screens use -------------------------------------------------------

  async list(vehicleId: string, order: string): Promise<LocalRecord<Entry>[]> {
    const rows = await this.db.getAllAsync<Row>(
      `SELECT * FROM ${this.shape.table} WHERE vehicle_id = ? AND deleted = 0 ORDER BY ${order}`,
      [vehicleId],
    );
    return rows.map((row) => this.toLocal(row));
  }

  /** Of every vehicle the user can open. */
  async listAll(): Promise<LocalRecord<Entry>[]> {
    const rows = await this.db.getAllAsync<Row>(
      `SELECT * FROM ${this.shape.table} WHERE deleted = 0
         AND vehicle_id IN (SELECT id FROM vehicles WHERE access_lost = 0)`,
      [],
    );
    return rows.map((row) => this.toLocal(row));
  }

  async get(id: string): Promise<LocalRecord<Entry> | null> {
    const row = await this.row(id);
    return row && row.deleted === 0 ? this.toLocal(row) : null;
  }

  add(id: string, vehicleId: string, entry: Entry): Promise<void> {
    return this.lock(async () => {
      await this.db.runAsync(
        `INSERT INTO ${this.shape.table} (id, vehicle_id, ${this.names}, dirty)
         VALUES (?, ?, ${this.marks}, 1)`,
        [id, vehicleId, ...this.shape.params(entry)],
      );
    });
  }

  edit(id: string, entry: Entry): Promise<void> {
    return this.lock(async () => {
      const row = await this.row(id);
      if (!row) return;
      // Saving over a conflict is choosing this version: it now goes on top of theirs.
      const theirs = this.parse(row.server_copy);
      await this.db.runAsync(
        `UPDATE ${this.shape.table} SET ${this.assignments}, dirty = 1, edits = edits + 1,
           error = NULL, server_copy = NULL, base = ?, revision = ?
         WHERE id = ?`,
        [
          ...this.shape.params(entry),
          row.server_copy ?? this.baseOf(row),
          theirs?.revision ?? row.revision,
          id,
        ],
      );
    });
  }

  delete(id: string): Promise<void> {
    return this.lock(async () => {
      const row = await this.row(id);
      if (!row) return;
      const vehicle = await this.db.getFirstAsync<{ access_lost: number }>(
        'SELECT access_lost FROM vehicles WHERE id = ?',
        [row.vehicle_id],
      );
      // Never sent, or sent and refused: either way the server does not have it.
      const serverHasNone = row.revision === null && (row.sent === 0 || row.error !== null);
      if (serverHasNone || vehicle?.access_lost === 1) return this.remove(id);
      await this.db.runAsync(
        `UPDATE ${this.shape.table} SET deleted = 1, dirty = 1, edits = edits + 1, error = NULL,
           server_copy = NULL, base = ? WHERE id = ?`,
        [row.server_copy ?? this.baseOf(row), id],
      );
    });
  }

  /**
   * Goes back to the server's version: the way out of a refused change, and one
   * of the two out of a conflict. Saving again is the other.
   */
  undo(id: string): Promise<void> {
    return this.lock(async () => {
      const row = await this.row(id);
      const theirs = row && this.parse(row.server_copy ?? row.base);
      if (theirs) await this.store(theirs);
    });
  }

  // --- What the sync engine uses ----------------------------------------------

  /** Changes to send, oldest first. Ones waiting for the user are left out. */
  async pending(): Promise<PendingChange<Entry>[]> {
    const rows = await this.db.getAllAsync<Row>(
      `SELECT * FROM ${this.shape.table}
       WHERE dirty = 1 AND error IS NULL AND server_copy IS NULL ORDER BY rowid`,
      [],
    );
    return rows.map((row) => ({
      id: row.id,
      vehicleId: row.vehicle_id,
      entry: this.shape.entryOf(row),
      revision: row.revision,
      isDeleted: row.deleted === 1,
      edits: row.edits,
    }));
  }

  /** Recorded before a create goes out: from here on the server may have the row. */
  markSent(id: string): Promise<void> {
    return this.lock(async () => {
      await this.db.runAsync(`UPDATE ${this.shape.table} SET sent = 1 WHERE id = ?`, [id]);
    });
  }

  /**
   * The server's answer to a create or an update. If the row was edited while
   * it was on its way, only the version is taken and the edit stays unsent. A
   * repeated create is answered with what was stored the first time, which may
   * be older than the row, so there the contents are compared too. False when
   * the server still lacks part of this very change, for an update to add.
   */
  confirmSaved(change: PendingChange<Entry>, saved: ServerRecord<Entry>): Promise<boolean> {
    return this.lock(async () => {
      const row = await this.row(change.id);
      if (!row) return true;
      const isCurrent = row.edits === change.edits && row.deleted === 0;
      const wasCreate = change.revision === null;
      if (isCurrent && (!wasCreate || this.shape.isSame(change.entry, saved))) {
        await this.store(saved);
        return true;
      }
      await this.rebase(saved);
      return !isCurrent;
    });
  }

  /** The server has no such row any more, whoever deleted it. */
  confirmGone(id: string): Promise<void> {
    return this.lock(() => this.remove(id));
  }

  /** Holds the change back until the user acts. A refused delete is shown again. */
  markRefused(change: PendingChange<Entry>, message: string): Promise<void> {
    return this.lock(async () => {
      await this.db.runAsync(
        `UPDATE ${this.shape.table} SET error = ?, deleted = 0 WHERE id = ? AND edits = ?`,
        [message, change.id, change.edits],
      );
    });
  }

  // --- Inside a write -----------------------------------------------------------

  async applyFromServer(record: ServerRecord<Entry>): Promise<void> {
    const row = await this.row(record.id);
    if (!row || row.dirty === 0) return this.store(record);
    // The feed repeats a row when sharing changes; it says nothing new.
    if (row.revision === record.revision) return;
    if (row.deleted === 0 && this.shape.isSame(this.shape.entryOf(row), record)) {
      return this.store(record);
    }
    // Deleting wins over an edit made elsewhere; it goes out against this version.
    // So does a create whose answer was lost: this is that answer.
    if (row.deleted === 1 || row.revision === null) return this.rebase(record);
    await this.db.runAsync(
      `UPDATE ${this.shape.table} SET server_copy = ?, error = NULL WHERE id = ?`,
      [JSON.stringify(record), record.id],
    );
  }

  async remove(id: string): Promise<void> {
    await this.db.runAsync(`DELETE FROM ${this.shape.table} WHERE id = ?`, [id]);
    await this.onRemoved(id);
  }

  /**
   * Drops what belongs to vehicles the user can no longer open, except changes
   * never sent. `open` is a JSON array of the ids of those they can.
   */
  async applyAccess(open: string): Promise<void> {
    const { table, keepWhenLost } = this.shape;
    const isOpen = '(SELECT value FROM json_each(?))';
    // Back again after being lost: what waited may now go through.
    await this.db.runAsync(
      `UPDATE ${table} SET error = NULL WHERE error = ? AND vehicle_id IN ${isOpen}`,
      [ACCESS_LOST, open],
    );
    await this.db.runAsync(
      `DELETE FROM ${table} WHERE vehicle_id NOT IN ${isOpen}
         AND (deleted = 1 OR (dirty = 0 ${keepWhenLost ? `AND NOT (${keepWhenLost})` : ''}))`,
      [open],
    );
    await this.db.runAsync(
      `UPDATE ${table} SET error = ?, server_copy = NULL WHERE vehicle_id NOT IN ${isOpen}`,
      [ACCESS_LOST, open],
    );
  }

  // --- Internals ----------------------------------------------------------------

  /** Moves a change that is still to be sent on top of the server's version. */
  private async rebase(theirs: ServerRecord<Entry>) {
    await this.db.runAsync(
      `UPDATE ${this.shape.table} SET revision = ?, base = ?, error = NULL WHERE id = ?`,
      [theirs.revision, JSON.stringify(theirs), theirs.id],
    );
  }

  /** The row exactly as the server has it, with nothing left to send. */
  private async store(record: ServerRecord<Entry>) {
    await this.db.runAsync(
      `INSERT OR REPLACE INTO ${this.shape.table} (id, vehicle_id, ${this.names}, revision, sent)
       VALUES (?, ?, ${this.marks}, ?, 1)`,
      [record.id, record.vehicleId, ...this.shape.params(record), record.revision],
    );
  }

  private row(id: string) {
    return this.db.getFirstAsync<Row>(`SELECT * FROM ${this.shape.table} WHERE id = ?`, [id]);
  }

  private parse(json: string | null) {
    return json ? (JSON.parse(json) as ServerRecord<Entry>) : null;
  }

  /** What the server has for a row about to change here: the row itself, if it was clean. */
  private baseOf(row: Row): string | null {
    if (row.dirty === 1 || row.revision === null) return row.base;
    const theirs: ServerRecord<Entry> = {
      ...this.shape.entryOf(row),
      id: row.id,
      vehicleId: row.vehicle_id,
      revision: row.revision,
    };
    return JSON.stringify(theirs);
  }

  private toLocal(row: Row): LocalRecord<Entry> {
    return {
      ...this.shape.entryOf(row),
      id: row.id,
      vehicleId: row.vehicle_id,
      revision: row.revision,
      isUnsent: row.dirty === 1,
      error: row.error,
      serverCopy: this.parse(row.server_copy),
      canUndo: row.dirty === 1 && (row.server_copy ?? row.base) !== null,
    };
  }
}
