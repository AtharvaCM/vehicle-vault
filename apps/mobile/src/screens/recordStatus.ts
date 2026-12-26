export const UNSENT = 'Saved on this phone, not sent yet';

type Synced = { serverCopy: unknown; error: string | null; isUnsent: boolean };

/** Where a record stands with the server, or null when there is nothing to say. */
export function recordStatus(record: Synced) {
  if (record.serverCopy)
    return { words: 'Changed in two places. Open to choose', tone: 'soon' } as const;
  if (record.error) return { words: 'Not accepted. Open to see why', tone: 'late' } as const;
  if (record.isUnsent) return { words: UNSENT, tone: 'fg3' } as const;
  return null;
}
