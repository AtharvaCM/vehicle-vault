import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { OAuthProvider } from '@prisma/client';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';

import { AppConfigService } from '../../config/app-config.service';
import type { OAuthProfile } from './oauth.service';

/**
 * Turns the ID token a phone gets from Google into the same profile the web
 * redirect ends in. The library checks the signature against Google's keys, the
 * issuer, the expiry and that the token was made for one of our client ids; a
 * token some other app obtained for its own users is refused.
 */
@Injectable()
export class GoogleIdTokenService {
  private readonly logger = new Logger(GoogleIdTokenService.name);
  private readonly client = new OAuth2Client();

  constructor(private readonly config: AppConfigService) {}

  async verify(idToken: string): Promise<OAuthProfile> {
    const audience = this.config.googleIdTokenAudiences;
    if (audience.length === 0) {
      throw new ServiceUnavailableException('Google sign-in is not set up.');
    }

    let payload: TokenPayload | undefined;
    try {
      payload = (await this.client.verifyIdToken({ idToken, audience })).getPayload();
    } catch (error) {
      this.logger.warn(`Refused a Google ID token: ${String(error).slice(0, 120)}`);
    }
    // An unverified address must not be able to claim the account that owns it.
    if (!payload?.sub || !payload.email || !payload.email_verified) {
      throw new UnauthorizedException('Google sign-in could not be verified.');
    }

    return {
      provider: OAuthProvider.google,
      providerAccountId: payload.sub,
      email: payload.email,
      emailVerified: true,
      name: payload.name || payload.email.split('@')[0] || 'Google user',
    };
  }
}
