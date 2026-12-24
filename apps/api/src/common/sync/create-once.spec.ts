import { ConflictException, GoneException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';

import { createOnce } from './create-once';

const duplicate = () =>
  new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' });
const stored = { row: 'stored', deletedAt: null, isSameRecord: true };

describe('createOnce', () => {
  it('just creates when the client sent no id', async () => {
    const find = vi.fn();
    await expect(createOnce({ id: undefined, find, create: async () => 'new' })).resolves.toBe(
      'new',
    );
    expect(find).not.toHaveBeenCalled();
  });

  it('answers a repeated create with the stored row, creating nothing', async () => {
    const create = vi.fn();
    await expect(createOnce({ id: 'a', find: async () => stored, create })).resolves.toBe('stored');
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses an id another record holds, before saying whether that one is deleted', async () => {
    const find = async () => ({ row: 'theirs', deletedAt: new Date(), isSameRecord: false });
    await expect(createOnce({ id: 'a', find, create: vi.fn() })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('says a deleted record is gone rather than bringing it back', async () => {
    const find = async () => ({ ...stored, deletedAt: new Date() });
    await expect(createOnce({ id: 'a', find, create: vi.fn() })).rejects.toBeInstanceOf(
      GoneException,
    );
  });

  it('settles a race with its own first attempt', async () => {
    const find = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(stored);
    const create = vi.fn().mockRejectedValue(duplicate());
    await expect(createOnce({ id: 'a', find, create })).resolves.toBe('stored');
  });

  it('passes on a clash over something other than the id', async () => {
    const create = vi.fn().mockRejectedValue(duplicate());
    await expect(createOnce({ id: 'a', find: async () => null, create })).rejects.toMatchObject({
      code: 'P2002',
    });
  });
});
