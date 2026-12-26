import {
  FuelLogSchema,
  MaintenanceRecordSchema,
  ReminderSchema,
  SyncChangesSchema,
  VehicleDocumentSchema,
} from '@vehicle-vault/shared';
import { z } from 'zod';

import { ApiError, OfflineError, SessionExpiredError } from '../api/errors';
import type { SessionClient } from '../api/sessionClient';
import { type FuelEntry, fromApi } from '../db/fuelLogRow';
import type { LocalStore } from '../db/localStore';
import type { LocalFile, PendingFile, ServerFile } from '../db/files';
import { paperBody, type PaperEntry, paperFromApi } from '../db/paperRow';
import {
  reminderBody,
  type ReminderEntry,
  reminderFromApi,
  reminderUpdate,
} from '../db/reminderRow';
import { serviceBody, type ServiceEntry, serviceFromApi } from '../db/serviceRow';
import type { PendingChange, ServerRecord, SyncColumns, SyncedTable } from '../db/syncedTable';

export type SyncOutcome = 'done' | 'offline' | 'signed-out' | 'failed';

/**
 * Reminders, services, papers and files are read one by one, and deletions of anything are
 * let in, so a new kind of paper or record cannot stop an old app from syncing.
 */
const PageSchema = SyncChangesSchema.pick({
  vehicles: true,
  fuelLogs: true,
  vehicleIds: true,
  cursor: true,
  hasMore: true,
}).extend({
  reminders: z.array(z.unknown()),
  serviceRecords: z.array(z.unknown()),
  documents: z.array(z.unknown()),
  attachments: z.array(z.unknown()),
  deleted: z.array(z.object({ type: z.string(), id: z.string() })),
});

const FileSchema = SyncChangesSchema.shape.attachments.element;

type Client = Pick<SessionClient, 'call' | 'download'>;

/** How one table's changes go to the API. */
type Route<Entry> = {
  create: (change: PendingChange<Entry>) => { path: string; body: object };
  path: (change: PendingChange<Entry>) => string;
  /** Where it is not `path`. */
  deletePath?: (change: PendingChange<Entry>) => string;
  updateBody: (entry: Entry) => object;
  read: (answer: unknown) => ServerRecord<Entry>;
};

const fuelLogRoute: Route<FuelEntry> = {
  create: ({ vehicleId, entry }) => ({ path: `/fuel-logs/vehicle/${vehicleId}`, body: entry }),
  path: ({ id }) => `/fuel-logs/${id}`,
  updateBody: fuelLogUpdate,
  read: (answer) => fromApi(FuelLogSchema.parse(answer)),
};

const reminderRoute: Route<ReminderEntry> = {
  create: ({ vehicleId, entry }) => ({
    path: `/vehicles/${vehicleId}/reminders`,
    body: reminderBody(entry),
  }),
  path: ({ id }) => `/reminders/${id}`,
  updateBody: reminderUpdate,
  read: (answer) => reminderFromApi(ReminderSchema.parse(answer)),
};

const serviceRoute: Route<ServiceEntry> = {
  create: ({ vehicleId, entry }) => ({
    path: `/vehicles/${vehicleId}/maintenance-records`,
    body: { ...serviceBody(entry), reminderId: entry.reminderId },
  }),
  path: ({ id }) => `/maintenance-records/${id}`,
  updateBody: serviceBody,
  read: (answer) => serviceFromApi(MaintenanceRecordSchema.parse(answer)),
};

const documentsOf = (vehicleId: string) => `/vehicles/${vehicleId}/documents`;

const paperRoute: Route<PaperEntry> = {
  create: ({ vehicleId, entry }) => ({ path: documentsOf(vehicleId), body: paperBody(entry) }),
  path: ({ id, vehicleId }) => `${documentsOf(vehicleId)}/${id}`,
  deletePath: ({ id, vehicleId, entry }) => `${documentsOf(vehicleId)}/${entry.kind}/${id}`,
  updateBody: paperBody,
  read: (answer) => paperFromApi(VehicleDocumentSchema.parse(answer)),
};

const VIEW_ONLY = 'You can only view this vehicle, not add to it.';

/**
 * Sends what was saved here, then fetches what changed there. Every step can be
 * cut off at any point and simply run again: creates carry their own id, edits
 * carry the version they were made on, and a page is stored with its cursor.
 */
export class SyncEngine {
  private running: Promise<SyncOutcome> | null = null;
  private again = false;

  constructor(
    private readonly client: Client,
    private readonly store: LocalStore,
    private readonly onError: (error: unknown) => void = () => undefined,
  ) {}

  /** Syncs now. A call during a run makes it go round once more, to pick up what was just saved. */
  sync(): Promise<SyncOutcome> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Brings one file to this phone now, because someone is waiting to see it. */
  async fetchFile(file: LocalFile): Promise<void> {
    const uri = this.store.files.temporaryUri(file);
    await this.client.download(`/attachments/${file.id}/file`, uri);
    await this.store.files.keepFetched(file, uri);
  }

  private async run(): Promise<SyncOutcome> {
    try {
      do {
        this.again = false;
        await this.push(this.store.fuelLogs, fuelLogRoute);
        await this.push(this.store.papers, paperRoute);
        // After papers, so that a renewal added with its paper finds it there.
        await this.push(this.store.reminders, reminderRoute);
        await this.push(this.store.services, serviceRoute);
        await this.pushOdometers();
        await this.pushFiles();
        await this.pull();
        await this.store.markSynced(new Date().toISOString());
        await this.fetchFiles();
      } while (this.again);
      return 'done';
    } catch (error) {
      if (error instanceof SessionExpiredError) return 'signed-out';
      if (error instanceof OfflineError) return 'offline';
      if (!(error instanceof ApiError && error.isTemporary)) this.onError(error);
      return 'failed';
    }
  }

  private async push<Entry, Row extends SyncColumns>(
    table: SyncedTable<Entry, Row>,
    route: Route<Entry>,
  ) {
    for (const change of await table.pending()) {
      try {
        await this.send(table, route, change);
      } catch (error) {
        if (!(error instanceof ApiError) || error.isTemporary) throw error;
        await this.settleRefusal(table, change, error);
      }
    }
  }

  private async send<Entry, Row extends SyncColumns>(
    table: SyncedTable<Entry, Row>,
    route: Route<Entry>,
    change: PendingChange<Entry>,
  ) {
    const { id, isDeleted } = change;
    let { revision } = change;

    if (revision === null) {
      // Also for one deleted since: an earlier try may still reach the server, and
      // would bring the record back unless it exists there to be deleted.
      await table.markSent(id);
      const { path, body } = route.create(change);
      const saved = route.read(
        await this.call(path, { method: 'POST', body: { id, ...withoutBlanks(body) } }),
      );
      const isWhole = await table.confirmSaved(change, saved);
      revision = saved.revision;
      if (isWhole && !isDeleted) return;
    }

    if (isDeleted) {
      // No version: deleting wins over whatever changed there meanwhile.
      await this.call((route.deletePath ?? route.path)(change), { method: 'DELETE' });
      await table.confirmGone(id);
      return;
    }

    const answer = await this.call(route.path(change), {
      method: 'PATCH',
      body: route.updateBody(change.entry),
      ifMatch: revision,
    });
    await table.confirmSaved({ ...change, revision }, route.read(answer));
  }

  private async settleRefusal<Entry, Row extends SyncColumns>(
    table: SyncedTable<Entry, Row>,
    change: PendingChange<Entry>,
    error: ApiError,
  ) {
    switch (error.status) {
      case 410:
        return table.confirmGone(change.id);
      case 404:
        // Deleted there: a delete has nothing left to do. Otherwise the pull that
        // follows says whether the record went or the whole vehicle did.
        if (change.isDeleted && change.revision !== null) return table.confirmGone(change.id);
        return;
      case 412:
        // Changed there too. The pull brings their version, and the user picks.
        return;
      case 403:
        return table.markRefused(change, VIEW_ONLY);
      default:
        return table.markRefused(change, error.message);
    }
  }

  /**
   * A reading only ever moves the odometer on. The server refuses one below its
   * own, which is then out of date, or one from someone who may no longer edit:
   * neither is worth asking the user about, so it is dropped.
   */
  private async pushOdometers() {
    for (const { id, reading } of await this.store.newOdometers()) {
      try {
        await this.call(`/vehicles/${id}/odometer`, {
          method: 'PATCH',
          body: { odometer: reading },
        });
        await this.store.confirmOdometer(id, reading);
      } catch (error) {
        if (!(error instanceof ApiError) || error.isTemporary) throw error;
        await this.store.dropOdometer(id, reading);
      }
    }
  }

  private async pushFiles() {
    const { files } = this.store;
    for (const file of await files.pending()) {
      try {
        await this.sendFile(file);
      } catch (error) {
        if (!(error instanceof ApiError) || error.isTemporary) throw error;
        const isGone = error.status === 410 || (error.status === 404 && file.isDeleted);
        if (isGone) await files.confirmGone(file.id);
        // 404: the pull says whether its owner or the vehicle went. 409: an earlier
        // try is still being stored.
        else if (error.status !== 404 && error.status !== 409) {
          await files.markRefused(file.id, error.status === 403 ? VIEW_ONLY : error.message);
        }
      }
    }
  }

  private async sendFile(file: PendingFile) {
    const { files } = this.store;
    if (file.isDeleted) {
      await this.call(`/attachments/${file.id}`, { method: 'DELETE' });
      return files.confirmGone(file.id);
    }
    if (!file.uri) {
      return files.markRefused(file.id, 'The file is no longer on this phone. Add it again.');
    }
    await files.markSent(file.id);
    const owner = file.kind ? `/vehicle-documents/${file.kind}` : '/maintenance-records';
    await this.call(`${owner}/${file.ownerId}/attachments`, {
      method: 'POST',
      file: { uri: file.uri, name: file.name, type: file.mimeType },
      fields: { ids: file.id },
    });
    await files.confirmStored(file.id);
  }

  /** Keeps the current papers' files on the phone. One that will not come does not stop the rest. */
  private async fetchFiles() {
    await this.store.files.reconcile();
    for (const file of await this.store.files.toFetch()) {
      // Something was just saved here: sending that comes first.
      if (this.again) return;
      try {
        await this.fetchFile(file);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
      }
    }
  }

  private async call(...args: Parameters<Client['call']>) {
    return withoutBlankText(await this.client.call(...args));
  }

  private async pull() {
    let hasMore = true;
    let hasRestarted = false;
    while (hasMore) {
      const cursor = await this.store.cursor();
      let answer: unknown;
      try {
        const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
        answer = await this.call(`/sync/changes${query}`);
      } catch (error) {
        const isBadCursor =
          error instanceof ApiError && (error.status === 410 || error.status === 400);
        if (!isBadCursor || !cursor || hasRestarted) throw error;
        hasRestarted = true;
        await this.store.resetForFullSync();
        continue;
      }

      const page = PageSchema.parse(answer);
      await this.store.applyPage({
        vehicles: page.vehicles.map(({ currentUserRole, ...vehicle }) => ({
          vehicle,
          role: currentUserRole,
        })),
        fuelLogs: page.fuelLogs.map(fromApi),
        reminders: known(ReminderSchema, page.reminders).map(reminderFromApi),
        services: known(MaintenanceRecordSchema, page.serviceRecords).map(serviceFromApi),
        papers: known(VehicleDocumentSchema, page.documents).map(paperFromApi),
        files: known(FileSchema, page.attachments).flatMap(fileFromApi),
        deleted: {
          fuelLogs: deletedIds(page, 'fuel_log'),
          reminders: deletedIds(page, 'reminder'),
          services: deletedIds(page, 'service_record'),
          papers: deletedIds(page, 'document'),
          files: deletedIds(page, 'attachment'),
        },
        vehicleIds: page.vehicleIds,
        cursor: page.cursor,
        hasMore: page.hasMore,
      });
      hasMore = page.hasMore;
    }
  }
}

const known = <T>(schema: z.ZodType<T>, items: unknown[]) =>
  items.flatMap((item) => {
    const result = schema.safeParse(item);
    return result.success ? [result.data] : [];
  });

const deletedIds = ({ deleted }: z.infer<typeof PageSchema>, kind: string) =>
  deleted.filter(({ type }) => type === kind).map(({ id }) => id);

function fileFromApi(file: z.infer<typeof FileSchema>): ServerFile[] {
  const ownerId =
    file.insurancePolicyId ??
    file.warrantyId ??
    file.complianceDocumentId ??
    file.maintenanceRecordId;
  if (!ownerId) return [];
  const { id, originalFileName: name, mimeType, size } = file;
  return [{ id, ownerId, name, mimeType, size }];
}

/** Nulls and all, so that a note cleared here is cleared there; only full tank cannot be null. */
function fuelLogUpdate({ isFullTank, ...entry }: FuelEntry) {
  return isFullTank === null ? entry : { ...entry, isFullTank };
}

/**
 * The API still holds "" where a form once stored an empty field, which the shared
 * schemas refuse. Left in, one such note would keep the whole garage from arriving.
 */
function withoutBlankText(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutBlankText);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, field]) => typeof field !== 'string' || field.trim() !== '')
      .map(([key, field]) => [key, withoutBlankText(field)]),
  );
}

function withoutBlanks(entry: object) {
  return Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== null));
}
