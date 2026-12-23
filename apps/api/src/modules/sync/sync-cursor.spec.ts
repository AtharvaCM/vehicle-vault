import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { decodeCursor, encodeCursor, endOfRevision, FEED_START } from './sync-cursor';

describe('sync cursor', () => {
  it('survives the round trip', () => {
    const position = { revision: 12, source: 3, id: '11111111-1111-4111-8111-111111111111' };
    expect(decodeCursor(encodeCursor(position))).toEqual(position);
    expect(decodeCursor(encodeCursor(endOfRevision(12))).revision).toBe(12);
  });

  it('starts from the beginning without one, and refuses a broken one', () => {
    expect(decodeCursor(undefined)).toEqual(FEED_START);
    for (const broken of ['nonsense', Buffer.from('1:x:1:y').toString('base64url')]) {
      expect(() => decodeCursor(broken)).toThrow(BadRequestException);
    }
  });
});
