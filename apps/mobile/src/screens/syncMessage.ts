import { ago } from '../lib/format';
import type { SyncOutcome } from '../lib/sync/syncEngine';

const fills = (count: number) => (count === 1 ? '1 fill-up' : `${count} fill-ups`);

/** One line on where things stand between this phone and the server. */
export function syncMessage({
  unsent,
  lastSyncedAt,
  outcome,
  isSyncing,
}: {
  unsent: number;
  lastSyncedAt: string | null;
  outcome: SyncOutcome | null;
  isSyncing: boolean;
}): string {
  if (isSyncing) return 'Syncing…';
  const waiting = unsent ? `${fills(unsent)} saved on this phone, not sent yet` : null;
  if (outcome === 'offline') return waiting ? `Offline. ${waiting}` : 'Offline';
  if (outcome === 'failed') return waiting ? `Could not sync. ${waiting}` : 'Could not sync';
  if (waiting) return waiting;
  return lastSyncedAt ? `Synced ${ago(lastSyncedAt)}` : 'Not synced yet';
}
