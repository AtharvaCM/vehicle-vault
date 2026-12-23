import { BadRequestException } from '@nestjs/common';

/**
 * A place in the feed, which is ordered by (revision, source, id). `source` is
 * the record's table, by the numbers in `sync.service.ts`.
 */
export type SyncPosition = { revision: number; source: number; id: string };

const FIRST_ID = '00000000-0000-0000-0000-000000000000';
const LAST_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const LAST_SOURCE = 99;
const VERSION = '1';
const PATTERN = /^1:(\d{1,10}):(\d{1,2}):([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

export const FEED_START: SyncPosition = { revision: 0, source: 0, id: FIRST_ID };

/** Past every record stamped up to `revision`. */
export function endOfRevision(revision: number): SyncPosition {
  return { revision, source: LAST_SOURCE, id: LAST_ID };
}

export function encodeCursor({ revision, source, id }: SyncPosition): string {
  return Buffer.from(`${VERSION}:${revision}:${source}:${id}`).toString('base64url');
}

export function decodeCursor(cursor: string | undefined): SyncPosition {
  if (!cursor) return FEED_START;
  const match = PATTERN.exec(Buffer.from(cursor, 'base64url').toString('utf8'));
  const revision = Number(match?.[1]);
  if (!match || revision > 2_147_483_647) {
    throw new BadRequestException('The sync cursor is not valid. Start again without one.');
  }
  return { revision, source: Number(match[2]), id: match[3]! };
}
