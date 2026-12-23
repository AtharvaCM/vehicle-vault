import type { Vehicle, VehicleRole } from '@vehicle-vault/shared';

import { migrate, type SqlDatabase, type SqlValue } from './database';
import {
  entryOf,
  type FuelEntry,
  type FuelLogRow,
  isSameEntry,
  type LocalFuelLog,
  parseCopy,
  type ServerFuelLog,
  toLocalFuelLog,
} from './fuelLogRow';

export type LocalVehicle = Vehicle & {
  role: VehicleRole;
  accessLost: boolean;
  /** The highest reading known here: the server's, or a fill-up it has not seen. */
  latestOdometer: number;
  lastFill: { date: string; price: number } | null;
  unsentCount: number;
};

/** One local change to send, with what is needed to tell if it is still current. */
export type PendingChange = {
  id: string;
  vehicleId: string;
  entry: FuelEntry;
  revision: number | null;
  isDeleted: boolean;
  edits: number;
};

export type ChangesPage = {
  vehicles: { vehicle: Vehicle; role: VehicleRole }[];
  fuelLogs: ServerFuelLog[];
  deletedFuelLogIds: string[];
  /** Every vehicle the user can open; any other goes. */
  vehicleIds: string[];
  cursor: string;
};

export type SyncCounts = { unsent: number; needsAttention: number };

type VehicleRow = {
  id: string;
  data: string;
  role: string;
  access_lost: number;
  max_odometer: number | null;
  last_date: string | null;
  last_price: number | null;
  unsent: number;
};

const CURSOR = 'cursor';
const LAST_SYNCED = 'last_synced_at';
export const ACCESS_LOST = 'This vehicle was deleted, or is no longer shared with you.';

const VEHICLES = `
  SELECT v.*,
    (SELECT MAX(odometer) FROM fuel_logs f WHERE f.vehicle_id = v.id AND deleted = 0) AS max_odometer,
    (SELECT date FROM fuel_logs f WHERE f.vehicle_id = v.id AND deleted = 0
      ORDER BY date DESC, odometer DESC LIMIT 1) AS last_date,
    (SELECT price FROM fuel_logs f WHERE f.vehicle_id = v.id AND deleted = 0
      ORDER BY date DESC, odometer DESC LIMIT 1) AS last_price,
    (SELECT COUNT(*) FROM fuel_logs f WHERE f.vehicle_id = v.id AND dirty = 1) AS unsent
  FROM vehicles v`;

/**
 * Everything the app shows, on the phone. Screens read and write only this;
 * the sync engine carries changes between it and the API.
 */
export class LocalStore {
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(private readonly db: SqlDatabase) {}

  static async open(db: SqlDatabase): Promise<LocalStore> {
    await migrate(db);
    return new LocalStore(db);
  }

  // --- What screens use -----------------------------------------------------

  async listVehicles(): Promise<LocalVehicle[]> {
    const rows = await this.db.getAllAsync<VehicleRow>(VEHICLES, []);
    return rows
      .map(toLocalVehicle)
      .sort((a, b) => (b.lastFill?.date ?? '').localeCompare(a.lastFill?.date ?? ''));
  }

  async getVehicle(id: string): Promise<LocalVehicle | null> {
    const row = await this.db.getFirstAsync<VehicleRow>(`${VEHICLES} WHERE v.id = ?`, [id]);
    return row && toLocalVehicle(row);
  }

  async listFuelLogs(vehicleId: string): Promise<LocalFuelLog[]> {
    const rows = await this.db.getAllAsync<FuelLogRow>(
      'SELECT * FROM fuel_logs WHERE vehicle_id = ? AND deleted = 0 ORDER BY date DESC, odometer DESC',
      [vehicleId],
    );
    return rows.map(toLocalFuelLog);
  }

  async getFuelLog(id: string): Promise<LocalFuelLog | null> {
    const row = await this.row(id);
    return row && row.deleted === 0 ? toLocalFuelLog(row) : null;
  }

  async counts(): Promise<SyncCounts> {
    const row = await this.db.getFirstAsync<{ unsent: number; attention: number }>(
      `SELECT COUNT(*) AS unsent,
         COALESCE(SUM(error IS NOT NULL OR server_copy IS NOT NULL), 0) AS attention
       FROM fuel_logs WHERE dirty = 1`,
      [],
    );
    return { unsent: row?.unsent ?? 0, needsAttention: row?.attention ?? 0 };
  }

  addFuelLog(id: string, vehicleId: string, entry: FuelEntry): Promise<void> {
    return this.write(async () => {
      await this.db.runAsync(
        `INSERT INTO fuel_logs (id, vehicle_id, ${ENTRY_COLUMNS}, dirty)
         VALUES (?, ?, ${ENTRY_MARKS}, 1)`,
        [id, vehicleId, ...entryParams(entry)],
      );
    });
  }

  editFuelLog(id: string, entry: FuelEntry): Promise<void> {
    return this.write(async () => {
      const row = await this.row(id);
      if (!row) return;
      // Saving over a conflict is choosing this version: it now goes on top of theirs.
      const theirs = parseCopy(row.server_copy);
      await this.db.runAsync(
        `UPDATE fuel_logs SET ${ENTRY_SET}, dirty = 1, edits = edits + 1, error = NULL,
           server_copy = NULL, base = ?, revision = ?
         WHERE id = ?`,
        [
          ...entryParams(entry),
          row.server_copy ?? baseOf(row),
          theirs?.revision ?? row.revision,
          id,
        ],
      );
    });
  }

  deleteFuelLog(id: string): Promise<void> {
    return this.write(async () => {
      const row = await this.row(id);
      if (!row) return;
      const vehicle = await this.db.getFirstAsync<{ access_lost: number }>(
        'SELECT access_lost FROM vehicles WHERE id = ?',
        [row.vehicle_id],
      );
      // Never sent, or sent and refused: either way the server does not have it.
      const serverHasNone = row.revision === null && (row.sent === 0 || row.error !== null);
      if (serverHasNone || vehicle?.access_lost === 1) {
        await this.db.runAsync('DELETE FROM fuel_logs WHERE id = ?', [id]);
        await this.dropEmptyLostVehicles();
        return;
      }
      await this.db.runAsync(
        `UPDATE fuel_logs SET deleted = 1, dirty = 1, edits = edits + 1, error = NULL,
           server_copy = NULL, base = ? WHERE id = ?`,
        [row.server_copy ?? baseOf(row), id],
      );
    });
  }

  /**
   * Goes back to the server's version: the way out of a refused change, and one
   * of the two out of a conflict. Saving again is the other.
   */
  undoChange(id: string): Promise<void> {
    return this.write(async () => {
      const row = await this.row(id);
      const theirs = row && parseCopy(row.server_copy ?? row.base);
      if (theirs) await this.store(theirs);
    });
  }

  async lastSyncedAt(): Promise<string | null> {
    return this.meta(LAST_SYNCED);
  }

  // --- What the sync engine uses --------------------------------------------

  /** Changes to send, oldest first. Ones waiting for the user are left out. */
  async pendingChanges(): Promise<PendingChange[]> {
    const rows = await this.db.getAllAsync<FuelLogRow>(
      `SELECT * FROM fuel_logs
       WHERE dirty = 1 AND error IS NULL AND server_copy IS NULL ORDER BY rowid`,
      [],
    );
    return rows.map((row) => ({
      id: row.id,
      vehicleId: row.vehicle_id,
      entry: entryOf(row),
      revision: row.revision,
      isDeleted: row.deleted === 1,
      edits: row.edits,
    }));
  }

  /** Recorded before a create goes out: from here on the server may have the row. */
  markSent(id: string): Promise<void> {
    return this.write(async () => {
      await this.db.runAsync('UPDATE fuel_logs SET sent = 1 WHERE id = ?', [id]);
    });
  }

  /**
   * The server's answer to a create or an update. If the row was edited while
   * it was on its way, only the version is taken and the edit stays unsent. A
   * repeated create is answered with what was stored the first time, which may
   * be older than the row, so there the contents are compared too.
   */
  confirmSaved(change: PendingChange, saved: ServerFuelLog): Promise<void> {
    return this.write(async () => {
      const row = await this.row(change.id);
      if (!row) return;
      const isCurrent = row.edits === change.edits && row.deleted === 0;
      const wasCreate = change.revision === null;
      if (isCurrent && (!wasCreate || isSameEntry(change.entry, saved))) {
        await this.store(saved);
      } else {
        await this.rebase(saved);
      }
    });
  }

  /** The server has no such row any more, whoever deleted it. */
  confirmGone(id: string): Promise<void> {
    return this.write(async () => {
      await this.db.runAsync('DELETE FROM fuel_logs WHERE id = ?', [id]);
    });
  }

  /** Holds the change back until the user acts. A refused delete is shown again. */
  markRefused(change: PendingChange, message: string): Promise<void> {
    return this.write(async () => {
      await this.db.runAsync(
        'UPDATE fuel_logs SET error = ?, deleted = 0 WHERE id = ? AND edits = ?',
        [message, change.id, change.edits],
      );
    });
  }

  cursor(): Promise<string | null> {
    return this.meta(CURSOR);
  }

  /** Stores a page and its cursor together, so neither can be kept without the other. */
  applyPage(page: ChangesPage): Promise<void> {
    return this.transaction(async () => {
      for (const { vehicle, role } of page.vehicles) {
        await this.db.runAsync(
          `INSERT INTO vehicles (id, data, role) VALUES (?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET data = excluded.data, role = excluded.role`,
          [vehicle.id, JSON.stringify(vehicle), role],
        );
      }
      for (const log of page.fuelLogs) await this.applyServerLog(log);
      for (const id of page.deletedFuelLogIds) {
        await this.db.runAsync('DELETE FROM fuel_logs WHERE id = ?', [id]);
      }
      await this.applyAccess(page.vehicleIds);
      await this.setMeta(CURSOR, page.cursor);
    });
  }

  markSynced(at: string): Promise<void> {
    return this.write(() => this.setMeta(LAST_SYNCED, at));
  }

  /** Forgets what the server said, keeping what it has not been told, before a full resync. */
  resetForFullSync(): Promise<void> {
    return this.transaction(async () => {
      await this.db.runAsync('DELETE FROM fuel_logs WHERE dirty = 0', []);
      await this.db.runAsync('DELETE FROM meta WHERE key = ?', [CURSOR]);
    });
  }

  /** Forgets everything, at sign-out. */
  wipe(): Promise<void> {
    return this.transaction(async () => {
      for (const table of ['fuel_logs', 'vehicles', 'meta']) {
        await this.db.runAsync(`DELETE FROM ${table}`, []);
      }
    });
  }

  // --- Internals --------------------------------------------------------------

  private async applyServerLog(log: ServerFuelLog) {
    const row = await this.row(log.id);
    if (!row || row.dirty === 0) return this.store(log);
    // The feed repeats a row when sharing changes; it says nothing new.
    if (row.revision === log.revision) return;

    // Deleting wins over an edit made elsewhere; it goes out against this version.
    // So does a create whose answer was lost: this is that answer.
    if (row.deleted === 1 || row.revision === null) {
      if (row.deleted === 0 && isSameEntry(entryOf(row), log)) return this.store(log);
      return this.rebase(log);
    }
    if (isSameEntry(entryOf(row), log)) return this.store(log);
    await this.db.runAsync('UPDATE fuel_logs SET server_copy = ?, error = NULL WHERE id = ?', [
      JSON.stringify(log),
      log.id,
    ]);
  }

  /** Drops vehicles the user can no longer open, except for fill-ups never sent. */
  private async applyAccess(vehicleIds: string[]) {
    const open = JSON.stringify(vehicleIds);
    const isOpen = '(SELECT value FROM json_each(?))';

    // Back again after being lost: its fill-ups may now go through.
    await this.db.runAsync(
      `UPDATE fuel_logs SET error = NULL
       WHERE error = ? AND vehicle_id IN ${isOpen}`,
      [ACCESS_LOST, open],
    );
    await this.db.runAsync(`UPDATE vehicles SET access_lost = (id NOT IN ${isOpen})`, [open]);
    await this.db.runAsync(
      `DELETE FROM fuel_logs WHERE vehicle_id NOT IN ${isOpen} AND (dirty = 0 OR deleted = 1)`,
      [open],
    );
    await this.db.runAsync(
      `UPDATE fuel_logs SET error = ?, server_copy = NULL WHERE vehicle_id NOT IN ${isOpen}`,
      [ACCESS_LOST, open],
    );
    await this.dropEmptyLostVehicles();
  }

  private async dropEmptyLostVehicles() {
    await this.db.runAsync(
      `DELETE FROM vehicles
       WHERE access_lost = 1 AND id NOT IN (SELECT vehicle_id FROM fuel_logs)`,
      [],
    );
  }

  /** Moves a change that is still to be sent on top of the server's version. */
  private async rebase(theirs: ServerFuelLog) {
    await this.db.runAsync(
      'UPDATE fuel_logs SET revision = ?, base = ?, error = NULL WHERE id = ?',
      [theirs.revision, JSON.stringify(theirs), theirs.id],
    );
  }

  /** The row exactly as the server has it, with nothing left to send. */
  private async store(log: ServerFuelLog) {
    await this.db.runAsync(
      `INSERT OR REPLACE INTO fuel_logs (id, vehicle_id, ${ENTRY_COLUMNS}, revision, sent)
       VALUES (?, ?, ${ENTRY_MARKS}, ?, 1)`,
      [log.id, log.vehicleId, ...entryParams(log), log.revision],
    );
  }

  private row(id: string) {
    return this.db.getFirstAsync<FuelLogRow>('SELECT * FROM fuel_logs WHERE id = ?', [id]);
  }

  private async meta(key: string) {
    const row = await this.db.getFirstAsync<{ value: string }>(
      'SELECT value FROM meta WHERE key = ?',
      [key],
    );
    return row?.value ?? null;
  }

  private async setMeta(key: string, value: string) {
    await this.db.runAsync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, value]);
  }

  /**
   * One write at a time. All of them share a connection, so a fill-up saved
   * while a page is being applied would otherwise join that transaction, and be
   * lost with it if it rolled back.
   */
  private write<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private transaction(work: () => Promise<void>): Promise<void> {
    return this.write(async () => {
      await this.db.execAsync('BEGIN IMMEDIATE');
      try {
        await work();
        await this.db.execAsync('COMMIT');
      } catch (error) {
        await this.db.execAsync('ROLLBACK');
        throw error;
      }
    });
  }
}

const ENTRY_FIELDS = [
  'date',
  'odometer',
  'quantity',
  'price',
  'total_cost',
  'is_full_tank',
  'payment_method',
  'location',
  'notes',
];
const ENTRY_COLUMNS = ENTRY_FIELDS.join(', ');
const ENTRY_MARKS = ENTRY_FIELDS.map(() => '?').join(', ');
const ENTRY_SET = ENTRY_FIELDS.map((field) => `${field} = ?`).join(', ');

function entryParams(entry: FuelEntry): SqlValue[] {
  return [
    entry.date,
    entry.odometer,
    entry.quantity,
    entry.price,
    entry.totalCost,
    entry.isFullTank === null ? null : Number(entry.isFullTank),
    entry.paymentMethod,
    entry.location,
    entry.notes,
  ];
}

/** What the server has for a row about to change here: the row itself, if it was clean. */
function baseOf(row: FuelLogRow): string | null {
  if (row.dirty === 1 || row.revision === null) return row.base;
  const theirs: ServerFuelLog = {
    ...entryOf(row),
    id: row.id,
    vehicleId: row.vehicle_id,
    revision: row.revision,
  };
  return JSON.stringify(theirs);
}

function toLocalVehicle(row: VehicleRow): LocalVehicle {
  const vehicle = JSON.parse(row.data) as Vehicle;
  return {
    ...vehicle,
    role: row.role as VehicleRole,
    accessLost: row.access_lost === 1,
    latestOdometer: Math.max(vehicle.odometer, row.max_odometer ?? 0),
    lastFill:
      row.last_date !== null && row.last_price !== null
        ? { date: row.last_date, price: row.last_price }
        : null,
    unsentCount: row.unsent,
  };
}
