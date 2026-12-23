import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GoogleIdTokenService } from './google-id-token.service';

const answer = (payload: object | undefined) =>
  vi
    .spyOn(OAuth2Client.prototype, 'verifyIdToken')
    .mockImplementation((async () => ({ getPayload: () => payload })) as never);

describe('GoogleIdTokenService', () => {
  const service = new GoogleIdTokenService({ googleIdTokenAudiences: ['web-client'] } as never);
  const payload = { sub: 'g-1', email: 'a@example.com', email_verified: true, name: 'Asha' };

  afterEach(() => vi.restoreAllMocks());

  it('returns the profile of a token made out to us', async () => {
    const verify = answer(payload);
    await expect(service.verify('token')).resolves.toEqual({
      provider: 'google',
      providerAccountId: 'g-1',
      email: 'a@example.com',
      emailVerified: true,
      name: 'Asha',
    });
    expect(verify).toHaveBeenCalledWith({ idToken: 'token', audience: ['web-client'] });
  });

  it('refuses an address Google has not verified', async () => {
    answer({ ...payload, email_verified: false });
    await expect(service.verify('token')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('refuses a token the library rejects', async () => {
    vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockImplementation((async () => {
      throw new Error('Wrong recipient');
    }) as never);
    await expect(service.verify('token')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('is unavailable, not permissive, when no client id is set', async () => {
    const unset = new GoogleIdTokenService({ googleIdTokenAudiences: [] } as never);
    await expect(unset.verify('token')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
