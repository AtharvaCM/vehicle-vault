import type { Vehicle, VehicleRole } from '@vehicle-vault/shared';

import { migrate, type SqlDatabase } from './database';
import type { FileStore } from './fileStore';
import {
  type FuelEntry,
  type FuelLogRow,
  fuelLogShape,
  type LocalFuelLog,
  type ServerFuelLog,
} from './fuelLogRow';
import { Files, HAS_UNSENT_FILE, type ServerFile, UNSENT_FILES } from './files';
import {
  type LocalPaper,
  type PaperEntry,
  type PaperRow,
  paperShape,
  type ServerPaper,
} from './paperRow';
import {
  type LocalReminder,
  type ReminderEntry,
  type ReminderRow,
  reminderShape,
  type ServerReminder,
} from './reminderRow';
import {
  type LocalService,
  type ServerService,
  type ServiceEntry,
  type ServiceRow,
  serviceShape,
} from './serviceRow';
import { SyncedTable } from './syncedTable';

export { ACCESS_LOST } from './syncedTable';

export type LocalVehicle = Vehicle & {
  role: VehicleRole;
  accessLost: boolean;
  /** The highest reading known here: the server's, or one it has not seen. */
  latestOdometer: number;
  /** A reading entered by itself is still to be sent. */
  isOdometerUnsent: boolean;
  lastFill: { date: string; price: number } | null;
  /** Fill-ups, reminders, services, papers, files and a reading not sent yet. */
  unsentCount: number;
};

export type ChangesPage = {
  vehicles: { vehicle: Vehicle; role: VehicleRole }[];
  fuelLogs: ServerFuelLog[];
  reminders: ServerReminder[];
  services: ServerService[];
  papers: ServerPaper[];
  files: ServerFile[];
  deleted: Record<'fuelLogs' | 'reminders' | 'services' | 'papers' | 'files', string[]>;
  /** Every vehicle the user can open; any other goes. */
  vehicleIds: string[];
  cursor: string;
  hasMore: boolean;
};

export type SyncCounts = { unsent: number; needsAttention: number };

type VehicleRow = {
  id: string;
  data: string;
  role: string;
  access_lost: number;
  new_odometer: number | null;
  max_odometer: number | null;
  last_date: string | null;
  last_price: number | null;
  unsent: number;
};

const CURSOR = 'cursor';
const LAST_SYNCED = 'last_synced_at';

const VEHICLES = `
  SELECT v.*,
    (SELECT MAX(odometer) FROM fuel_logs f WHERE f.vehicle_id = v.id AND deleted = 0) AS max_odometer,
    (SELECT date FROM fuel_logs f WHERE f.vehicle_id = v.id AND deleted = 0
      ORDER BY date DESC, odometer DESC LIMIT 1) AS last_date,
    (SELECT price FROM fuel_logs f WHERE f.vehicle_id = v.id AND deleted = 0
      ORDER BY date DESC, odometer DESC LIMIT 1) AS last_price,
    (SELECT COUNT(*) FROM fuel_logs f WHERE f.vehicle_id = v.id AND dirty = 1)
      + (SELECT COUNT(*) FROM reminders r WHERE r.vehicle_id = v.id AND dirty = 1)
      + (SELECT COUNT(*) FROM services s WHERE s.vehicle_id = v.id AND dirty = 1)
      + (SELECT COUNT(*) FROM papers p WHERE p.vehicle_id = v.id AND dirty = 1)
      + (SELECT COUNT(*) FROM ${UNSENT_FILES} f WHERE f.vehicle_id = v.id)
      + (v.new_odometer IS NOT NULL) AS unsent
  FROM vehicles v`;

/**
 * Everything the app shows, on the phone. Screens read and write only this;
 * the sync engine carries changes between it and the API.
 */
export class LocalStore {
  private queue: Promise<unknown> = Promise.resolve();

  readonly fuelLogs: SyncedTable<FuelEntry, FuelLogRow>;
  readonly reminders: SyncedTable<ReminderEntry, ReminderRow>;
  readonly services: SyncedTable<ServiceEntry, ServiceRow>;
  readonly papers: SyncedTable<PaperEntry, PaperRow>;
  readonly files: Files;

  private constructor(
    private readonly db: SqlDatabase,
    files: FileStore,
  ) {
    const lock = this.write.bind(this);
    this.fuelLogs = new SyncedTable(db, lock, fuelLogShape, () => this.dropEmptyLostVehicles());
    this.reminders = new SyncedTable(db, lock, reminderShape, async (id) => {
      // The server would refuse a service that names a reminder it no longer has.
      await db.runAsync('UPDATE services SET reminder_id = NULL WHERE reminder_id = ?', [id]);
      await this.dropEmptyLostVehicles();
    });
    const removeFiles = async (id: string) => {
      await this.files.removeOf(id);
      await this.dropEmptyLostVehicles();
    };
    this.services = new SyncedTable(db, lock, serviceShape, removeFiles);
    this.papers = new SyncedTable(db, lock, paperShape, removeFiles);
    this.files = new Files(db, lock, this.transaction.bind(this), files);
  }

  static async open(db: SqlDatabase, files: FileStore): Promise<LocalStore> {
    await migrate(db);
    return new LocalStore(db, files);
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

  /** Keeps a new reading, to be sent. */
  setOdometer(vehicleId: string, reading: number): Promise<void> {
    return this.write(async () => {
      await this.db.runAsync('UPDATE vehicles SET new_odometer = ? WHERE id = ?', [
        reading,
        vehicleId,
      ]);
    });
  }

  listFuelLogs = (vehicleId: string): Promise<LocalFuelLog[]> =>
    this.fuelLogs.list(vehicleId, 'date DESC, odometer DESC');
  getFuelLog = (id: string): Promise<LocalFuelLog | null> => this.fuelLogs.get(id);
  addFuelLog = (id: string, vehicleId: string, entry: FuelEntry) =>
    this.fuelLogs.add(id, vehicleId, entry);
  editFuelLog = (id: string, entry: FuelEntry) => this.fuelLogs.edit(id, entry);
  deleteFuelLog = (id: string) => this.fuelLogs.delete(id);
  undoChange = (id: string) => this.fuelLogs.undo(id);

  /** Latest first; `splitPapers` says which of them count now. */
  async listPapers(vehicleId: string): Promise<LocalPaper[]> {
    return this.withFiles(
      await this.papers.list(vehicleId, 'COALESCE(end_date, start_date) DESC, rowid DESC'),
    );
  }

  async listReminders(vehicleId: string): Promise<LocalReminder[]> {
    return this.withAnswers(await this.reminders.list(vehicleId, 'completed_at DESC, rowid DESC'));
  }

  /** Of every vehicle the user can open. */
  async listAllReminders(): Promise<LocalReminder[]> {
    return this.withAnswers(await this.reminders.listAll());
  }

  async getReminder(id: string): Promise<LocalReminder | null> {
    const reminder = await this.reminders.get(id);
    return reminder && (await this.withAnswers([reminder]))[0]!;
  }

  async listServices(vehicleId: string): Promise<LocalService[]> {
    return this.withFiles(
      await this.services.list(vehicleId, 'date DESC, odometer DESC, rowid DESC'),
    );
  }

  async counts(): Promise<SyncCounts> {
    const row = await this.db.getFirstAsync<{ unsent: number; attention: number }>(
      `SELECT COUNT(*) AS unsent, COALESCE(SUM(needs_user), 0) AS attention FROM (
         SELECT error IS NOT NULL OR server_copy IS NOT NULL AS needs_user
           FROM fuel_logs WHERE dirty = 1
         UNION ALL
         SELECT error IS NOT NULL OR server_copy IS NOT NULL FROM reminders WHERE dirty = 1
         UNION ALL
         SELECT error IS NOT NULL OR server_copy IS NOT NULL FROM services WHERE dirty = 1
         UNION ALL
         SELECT error IS NOT NULL OR server_copy IS NOT NULL FROM papers WHERE dirty = 1
         UNION ALL
         SELECT error IS NOT NULL FROM ${UNSENT_FILES}
         UNION ALL
         SELECT 0 FROM vehicles WHERE new_odometer IS NOT NULL
       )`,
      [],
    );
    return { unsent: row?.unsent ?? 0, needsAttention: row?.attention ?? 0 };
  }

  /** Whether everything unsent is a fill-up, which is worth saying by name. */
  async onlyFillUpsUnsent(): Promise<boolean> {
    const row = await this.db.getFirstAsync<{ other: number }>(
      `SELECT (SELECT COUNT(*) FROM reminders WHERE dirty = 1)
         + (SELECT COUNT(*) FROM services WHERE dirty = 1)
         + (SELECT COUNT(*) FROM papers WHERE dirty = 1)
         + (SELECT COUNT(*) FROM files WHERE dirty = 1)
         + (SELECT COUNT(*) FROM vehicles WHERE new_odometer IS NOT NULL) AS other`,
      [],
    );
    return (row?.other ?? 0) === 0;
  }

  async lastSyncedAt(): Promise<string | null> {
    return this.meta(LAST_SYNCED);
  }

  // --- What the sync engine uses --------------------------------------------

  cursor(): Promise<string | null> {
    return this.meta(CURSOR);
  }

  /** Stores a page and its cursor together, so neither can be kept without the other. */
  applyPage(page: ChangesPage): Promise<void> {
    return this.transaction(async () => {
      for (const { vehicle, role } of page.vehicles) await this.putVehicle(vehicle, role);
      for (const log of page.fuelLogs) await this.fuelLogs.applyFromServer(log);
      for (const reminder of page.reminders) await this.reminders.applyFromServer(reminder);
      for (const service of page.services) await this.services.applyFromServer(service);
      for (const paper of page.papers) await this.papers.applyFromServer(paper);
      for (const file of page.files) await this.files.applyFromServer(file);
      for (const id of page.deleted.fuelLogs) await this.fuelLogs.remove(id);
      for (const id of page.deleted.reminders) await this.reminders.remove(id);
      for (const id of page.deleted.services) await this.services.remove(id);
      for (const id of page.deleted.papers) await this.papers.remove(id);
      for (const id of page.deleted.files) await this.files.remove(id);
      await this.applyAccess(page.vehicleIds);
      if (!page.hasMore) await this.files.removeOrphans();
      await this.setMeta(CURSOR, page.cursor);
    });
  }

  /** One just added on the server from here, to show before the feed brings it. */
  addVehicle(vehicle: Vehicle, role: VehicleRole): Promise<void> {
    return this.write(() => this.putVehicle(vehicle, role));
  }

  /** One changed on the server from here. The user's role in it is as it was. */
  putVehicleFromServer(vehicle: Vehicle): Promise<void> {
    return this.write(async () => {
      await this.db.runAsync('UPDATE vehicles SET data = ? WHERE id = ?', [
        JSON.stringify(vehicle),
        vehicle.id,
      ]);
    });
  }

  newOdometers(): Promise<{ id: string; reading: number }[]> {
    return this.db.getAllAsync(
      `SELECT id, new_odometer AS reading FROM vehicles
       WHERE new_odometer IS NOT NULL AND access_lost = 0`,
      [],
    );
  }

  /** The server has this reading, which may no longer be the last one entered here. */
  confirmOdometer(id: string, reading: number): Promise<void> {
    return this.write(async () => {
      await this.db.runAsync(
        "UPDATE vehicles SET data = json_set(data, '$.odometer', ?) WHERE id = ?",
        [reading, id],
      );
      await this.clearOdometer(id, reading);
    });
  }

  /** The server will never take this reading, so there is nothing to keep it for. */
  dropOdometer(id: string, reading: number): Promise<void> {
    return this.write(() => this.clearOdometer(id, reading));
  }

  markSynced(at: string): Promise<void> {
    return this.write(() => this.setMeta(LAST_SYNCED, at));
  }

  /** Forgets what the server said, keeping what it has not been told, before a full resync. */
  resetForFullSync(): Promise<void> {
    return this.transaction(async () => {
      // Contents stay on disk, for `reconcile` to match with the rows the feed brings back.
      await this.db.runAsync('DELETE FROM files WHERE dirty = 0', []);
      await this.db.runAsync('DELETE FROM fuel_logs WHERE dirty = 0', []);
      await this.db.runAsync('DELETE FROM reminders WHERE dirty = 0', []);
      for (const table of ['services', 'papers']) {
        await this.db.runAsync(
          `DELETE FROM ${table} WHERE dirty = 0 AND NOT (${HAS_UNSENT_FILE})`,
          [],
        );
      }
      await this.db.runAsync('DELETE FROM meta WHERE key = ?', [CURSOR]);
    });
  }

  /** Forgets a vehicle its owner deleted, with what was never sent of it. */
  async forgetVehicle(id: string): Promise<void> {
    await this.transaction(async () => {
      await this.db.runAsync(
        `DELETE FROM files WHERE owner_id IN (
           SELECT id FROM papers WHERE vehicle_id = ? UNION ALL
           SELECT id FROM services WHERE vehicle_id = ?)`,
        [id, id],
      );
      for (const table of ['fuel_logs', 'reminders', 'services', 'papers']) {
        await this.db.runAsync(`DELETE FROM ${table} WHERE vehicle_id = ?`, [id]);
      }
      await this.db.runAsync('DELETE FROM vehicles WHERE id = ?', [id]);
    });
    await this.files.reconcile();
  }

  /** Forgets everything, at sign-out. */
  async wipe(): Promise<void> {
    await this.transaction(async () => {
      for (const table of [
        'fuel_logs',
        'reminders',
        'services',
        'papers',
        'files',
        'vehicles',
        'meta',
      ]) {
        await this.db.runAsync(`DELETE FROM ${table}`, []);
      }
    });
    await this.files.reconcile();
  }

  // --- Internals --------------------------------------------------------------

  private async putVehicle(vehicle: Vehicle, role: VehicleRole) {
    await this.db.runAsync(
      `INSERT INTO vehicles (id, data, role) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET data = excluded.data, role = excluded.role`,
      [vehicle.id, JSON.stringify(vehicle), role],
    );
  }

  private async clearOdometer(id: string, reading: number) {
    await this.db.runAsync(
      'UPDATE vehicles SET new_odometer = NULL WHERE id = ? AND new_odometer = ?',
      [id, reading],
    );
  }

  /** In a list, a record is unsent, or has an error, when one of its files is or has. */
  private async withFiles<T extends { id: string; isUnsent: boolean; error: string | null }>(
    records: T[],
  ): Promise<T[]> {
    const files = await this.db.getAllAsync<{ owner_id: string; error: string | null }>(
      `SELECT owner_id, MAX(error) AS error FROM files
       WHERE dirty = 1 AND owner_id IN (SELECT value FROM json_each(?)) GROUP BY owner_id`,
      [JSON.stringify(records.map(({ id }) => id))],
    );
    const unsent = new Map(files.map((row) => [row.owner_id, row.error]));
    return records.map((record) => ({
      ...record,
      isUnsent: record.isUnsent || unsent.has(record.id),
      error: record.error ?? unsent.get(record.id) ?? null,
    }));
  }

  /**
   * A reminder shows as done as soon as its service is logged here. The server is
   * what completes it, when the service arrives, so that the next one is counted
   * from that service. If it refuses the service, the reminder is open again.
   */
  private async withAnswers(reminders: LocalReminder[]): Promise<LocalReminder[]> {
    const services = await this.db.getAllAsync<{ reminder_id: string; date: string }>(
      `SELECT reminder_id, date FROM services
       WHERE reminder_id IS NOT NULL AND deleted = 0 AND error IS NULL`,
      [],
    );
    if (services.length === 0) return reminders;
    const answers = new Map(services.map((row) => [row.reminder_id, row.date]));
    return reminders.map((reminder) => ({
      ...reminder,
      completedAt: reminder.completedAt ?? answers.get(reminder.id) ?? null,
    }));
  }

  /** Drops vehicles the user can no longer open, except for changes never sent. */
  private async applyAccess(vehicleIds: string[]) {
    const open = JSON.stringify(vehicleIds);
    await this.db.runAsync(
      'UPDATE vehicles SET access_lost = (id NOT IN (SELECT value FROM json_each(?)))',
      [open],
    );
    await this.db.runAsync('UPDATE vehicles SET new_odometer = NULL WHERE access_lost = 1', []);
    await this.fuelLogs.applyAccess(open);
    await this.reminders.applyAccess(open);
    await this.services.applyAccess(open);
    await this.papers.applyAccess(open);
    await this.dropEmptyLostVehicles();
  }

  private async dropEmptyLostVehicles() {
    await this.db.runAsync(
      `DELETE FROM vehicles WHERE access_lost = 1
         AND id NOT IN (SELECT vehicle_id FROM fuel_logs)
         AND id NOT IN (SELECT vehicle_id FROM reminders)
         AND id NOT IN (SELECT vehicle_id FROM services)
         AND id NOT IN (SELECT vehicle_id FROM papers)`,
      [],
    );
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

function toLocalVehicle(row: VehicleRow): LocalVehicle {
  const vehicle = JSON.parse(row.data) as Vehicle;
  return {
    ...vehicle,
    role: row.role as VehicleRole,
    accessLost: row.access_lost === 1,
    latestOdometer: Math.max(vehicle.odometer, row.max_odometer ?? 0, row.new_odometer ?? 0),
    isOdometerUnsent: row.new_odometer !== null,
    lastFill:
      row.last_date !== null && row.last_price !== null
        ? { date: row.last_date, price: row.last_price }
        : null,
    unsentCount: row.unsent,
  };
}
