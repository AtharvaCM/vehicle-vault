import {
  BadRequestException,
  createParamDecorator,
  PreconditionFailedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

const REVISION = /^(?:W\/)?"?(\d{1,10})"?$/;

/** The revision an `If-Match` header names; undefined when the caller sent none. */
export function parseExpectedRevision(header: string | undefined): number | undefined {
  const value = header?.trim();
  if (!value || value === '*') return undefined;
  const match = REVISION.exec(value);
  const revision = match ? Number(match[1]) : NaN;
  if (!Number.isSafeInteger(revision) || revision > 2_147_483_647) {
    throw new BadRequestException('If-Match must be the revision of the record.');
  }
  return revision;
}

/**
 * The revision the caller last saw, from `If-Match`. Optional: a client that
 * sends none keeps today's last-write-wins behaviour.
 */
export const ExpectedRevision = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => {
    const request = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined> }>();
    return parseExpectedRevision(request.headers['if-match']);
  },
);

/** The `where` of a versioned write: the check and the write are one statement. */
export function atRevision(id: string, expectedRevision: number | undefined) {
  return expectedRevision === undefined ? { id } : { id, revision: expectedRevision };
}

/** Runs a write built on `atRevision`, answering 412 when the record has moved on. */
export async function checkingRevision<T>(
  expectedRevision: number | undefined,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (
      expectedRevision !== undefined &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2025'
    ) {
      throw new PreconditionFailedException('This record has changed since you last loaded it.');
    }
    throw error;
  }
}
