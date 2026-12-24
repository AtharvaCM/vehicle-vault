import { ago } from '../lib/format';
import type { SyncOutcome } from '../lib/sync/syncEngine';

/** "2 fill-ups", or "2 changes" once a paper or a file is among them. */
export function changesWords(count: number, onlyFillUps: boolean) {
  const noun = onlyFillUps ? 'fill-up' : 'change';
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}

/** One line on where things stand between this phone and the server. */
export function syncMessage({
  unsent,
  onlyFillUps,
  lastSyncedAt,
  outcome,
  isSyncing,
}: {
  unsent: number;
  onlyFillUps: boolean;
  lastSyncedAt: string | null;
  outcome: SyncOutcome | null;
  isSyncing: boolean;
}): string {
  if (isSyncing) return 'Syncing…';
  const waiting = unsent
    ? `${changesWords(unsent, onlyFillUps)} saved on this phone, not sent yet`
    : null;
  if (outcome === 'offline') return waiting ? `Offline. ${waiting}` : 'Offline';
  if (outcome === 'failed') return waiting ? `Could not sync. ${waiting}` : 'Could not sync';
  if (waiting) return waiting;
  return lastSyncedAt ? `Synced ${ago(lastSyncedAt)}` : 'Not synced yet';
}
