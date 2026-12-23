import { ConflictException, GoneException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** A row already stored under the id a client sent, live or soft-deleted. */
export type StoredRow<Row> = {
  row: Row;
  deletedAt: Date | null;
  /** Whether it is the record this create is about: same parent, same owner. */
  isSameRecord: boolean;
};

type CreateOnceInput<Row> = {
  /** Minted by the client; absent when the server is to choose one. */
  id: string | undefined;
  /** Reads past the soft-delete filter (`prisma.withDeleted`). */
  find: (id: string) => Promise<StoredRow<Row> | null>;
  create: () => Promise<Row>;
};

/**
 * Creates a row under a client-made id at most once. A phone that never saw the
 * answer to its first attempt sends the same create again and gets the stored
 * record back, with no second row and no second audit event.
 *
 * What is stored wins: the retry's fields are not applied, so a client that
 * edited the record in between compares the answer and sends an update.
 */
export async function createOnce<Row>({ id, find, create }: CreateOnceInput<Row>): Promise<Row> {
  if (!id) return create();

  const stored = await find(id);
  if (stored) return settle(stored);

  try {
    return await create();
  } catch (error) {
    // The first attempt may still have been running when this one looked. Any
    // other unique violation (a duplicate plate) has no row under this id.
    if (!isUniqueViolation(error)) throw error;
    const winner = await find(id);
    if (!winner) throw error;
    return settle(winner);
  }
}

function settle<Row>(stored: StoredRow<Row>): Row {
  if (!stored.isSameRecord) {
    throw new ConflictException('This id is already used by another record.');
  }
  if (stored.deletedAt) {
    throw new GoneException('This record has been deleted.');
  }
  return stored.row;
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
