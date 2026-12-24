import { ServiceUnavailableException } from '@nestjs/common';

import type { PrismaService } from '../../common/prisma/prisma.service';

/** The key `stamp_sync_revision` takes; repeated from the offline_sync migration. */
const SYNC_LOCK_KEY = 728146001;
const ATTEMPTS = 40;
const WAIT_MS = 50;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The highest revision that is safe to hand out as a cursor: every number up to
 * it is committed or was rolled back.
 *
 * Numbers are taken in one order and committed in another, so reading the
 * sequence alone could pass a write still in flight, which would then be
 * skipped for good. Writers hold a shared lock until they commit, so getting
 * the exclusive one, even for an instant, means none is in flight.
 *
 * It is tried for rather than waited for: a queued exclusive lock would hold up
 * every writer behind it, and could deadlock with two of them on one row.
 */
export async function readSettledRevision(prisma: PrismaService): Promise<number> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const revision = await prisma.$transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(${SYNC_LOCK_KEY}::bigint) AS "acquired"`;
      if (!lock?.acquired) return null;
      const [sequence] = await tx.$queryRaw<{ revision: number }[]>`
        SELECT CASE WHEN is_called THEN last_value ELSE 0 END::int AS "revision"
        FROM "sync_revision_seq"`;
      return sequence?.revision ?? 0;
    });
    if (revision !== null) return revision;
    await wait(WAIT_MS);
  }
  throw new ServiceUnavailableException('Sync is busy. Try again in a moment.');
}
