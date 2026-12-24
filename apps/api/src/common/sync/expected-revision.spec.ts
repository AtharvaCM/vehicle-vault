import { BadRequestException, PreconditionFailedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import { atRevision, checkingRevision, parseExpectedRevision } from './expected-revision';

const notFound = new Prisma.PrismaClientKnownRequestError('none', {
  code: 'P2025',
  clientVersion: 'test',
});

describe('expected revision', () => {
  it('reads If-Match with or without the quotes', () => {
    expect(parseExpectedRevision('42')).toBe(42);
    expect(parseExpectedRevision('"42"')).toBe(42);
    expect(parseExpectedRevision(undefined)).toBeUndefined();
    expect(parseExpectedRevision('*')).toBeUndefined();
    expect(() => parseExpectedRevision('abc')).toThrow(BadRequestException);
    expect(() => parseExpectedRevision('9999999999')).toThrow(BadRequestException);
  });

  it('puts the check in the write itself', () => {
    expect(atRevision('a', 3)).toEqual({ id: 'a', revision: 3 });
    expect(atRevision('a', undefined)).toEqual({ id: 'a' });
  });

  it('answers 412 only when a revision was asked for', async () => {
    const write = () => Promise.reject(notFound);
    await expect(checkingRevision(3, write)).rejects.toBeInstanceOf(PreconditionFailedException);
    await expect(checkingRevision(undefined, write)).rejects.toBe(notFound);
  });
});
