import { FuelLogSchema, SyncChangesSchema } from '@vehicle-vault/shared';

import { ApiError, OfflineError, SessionExpiredError } from '../api/errors';
import type { SessionClient } from '../api/sessionClient';
import { type FuelEntry, fromApi } from '../db/fuelLogRow';
import type { LocalStore, PendingChange } from '../db/localStore';

export type SyncOutcome = 'done' | 'offline' | 'signed-out' | 'failed';

/** Only what the app keeps, so a new kind of document cannot stop an old app from syncing. */
const PageSchema = SyncChangesSchema.pick({
  vehicles: true,
  fuelLogs: true,
  deleted: true,
  vehicleIds: true,
  cursor: true,
  hasMore: true,
});

type Client = Pick<SessionClient, 'call'>;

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

  private async run(): Promise<SyncOutcome> {
    try {
      do {
        this.again = false;
        await this.push();
        await this.pull();
      } while (this.again);
      await this.store.markSynced(new Date().toISOString());
      return 'done';
    } catch (error) {
      if (error instanceof SessionExpiredError) return 'signed-out';
      if (error instanceof OfflineError) return 'offline';
      if (!(error instanceof ApiError && error.isTemporary)) this.onError(error);
      return 'failed';
    }
  }

  private async push() {
    for (const change of await this.store.pendingChanges()) {
      try {
        await this.send(change);
      } catch (error) {
        if (!(error instanceof ApiError) || error.isTemporary) throw error;
        await this.settleRefusal(change, error);
      }
    }
  }

  private async send(change: PendingChange) {
    const { id, isDeleted } = change;
    let { revision } = change;

    if (revision === null) {
      // Also for one deleted since: an earlier try may still reach the server, and
      // would bring the fill-up back unless it exists there to be deleted.
      await this.store.markSent(id);
      const saved = await this.save(`/fuel-logs/vehicle/${change.vehicleId}`, {
        method: 'POST',
        body: { id, ...withoutBlanks(change.entry) },
      });
      await this.store.confirmSaved(change, saved);
      revision = saved.revision;
      if (!isDeleted) return;
    }

    if (isDeleted) {
      // No version: deleting wins over whatever changed there meanwhile.
      await this.client.call(`/fuel-logs/${id}`, { method: 'DELETE' });
      await this.store.confirmGone(id);
      return;
    }

    const saved = await this.save(`/fuel-logs/${id}`, {
      method: 'PATCH',
      body: updateBody(change.entry),
      ifMatch: revision,
    });
    await this.store.confirmSaved(change, saved);
  }

  private async save(path: string, options: Parameters<Client['call']>[1]) {
    return fromApi(FuelLogSchema.parse(await this.client.call(path, options)));
  }

  private async settleRefusal(change: PendingChange, error: ApiError) {
    switch (error.status) {
      case 410:
        return this.store.confirmGone(change.id);
      case 404:
        // Deleted there: a delete has nothing left to do. Otherwise the pull that
        // follows says whether the fill-up went or the whole vehicle did.
        if (change.isDeleted && change.revision !== null) return this.store.confirmGone(change.id);
        return;
      case 412:
        // Changed there too. The pull brings their version, and the user picks.
        return;
      case 403:
        return this.store.markRefused(change, 'You can only view this vehicle, not add to it.');
      default:
        return this.store.markRefused(change, error.message);
    }
  }

  private async pull() {
    let hasMore = true;
    let hasRestarted = false;
    while (hasMore) {
      const cursor = await this.store.cursor();
      let answer: unknown;
      try {
        const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
        answer = await this.client.call(`/sync/changes${query}`);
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
        deletedFuelLogIds: page.deleted
          .filter(({ type }) => type === 'fuel_log')
          .map(({ id }) => id),
        vehicleIds: page.vehicleIds,
        cursor: page.cursor,
      });
      hasMore = page.hasMore;
    }
  }
}

/** Nulls and all, so that a note cleared here is cleared there; only full tank cannot be null. */
function updateBody({ isFullTank, ...entry }: FuelEntry) {
  return isFullTank === null ? entry : { ...entry, isFullTank };
}

function withoutBlanks(entry: FuelEntry) {
  return Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== null));
}
