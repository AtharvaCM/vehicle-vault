import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library';
import { compare, hash } from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from './auth.service';
import { RateLimitedException } from '../../common/rate-limit/rate-limited.exception';

describe('AuthService', () => {
  const productEvents = { record: vi.fn(), recordFirst: vi.fn() };
  type UserDelegateMock = {
    create: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };

  type PrismaMock = {
    user: UserDelegateMock;
  };

  type JwtServiceMock = {
    signAsync: ReturnType<typeof vi.fn>;
    verifyAsync: ReturnType<typeof vi.fn>;
  };

  type AppConfigServiceMock = {
    frontendOrigin: string;
    isProduction: boolean;
    jwtRefreshExpiresIn: string;
    jwtRefreshSecret: string;
  };

  type MailServiceMock = {
    isConfigured: boolean;
    sendPasswordResetEmail: ReturnType<typeof vi.fn>;
    sendVerificationEmail: ReturnType<typeof vi.fn>;
  };

  type TokenServiceMock = {
    issueEmailVerification: ReturnType<typeof vi.fn>;
    consumeEmailVerification: ReturnType<typeof vi.fn>;
    issuePasswordReset: ReturnType<typeof vi.fn>;
    consumePasswordReset: ReturnType<typeof vi.fn>;
    startSession: ReturnType<typeof vi.fn>;
    rotateSession: ReturnType<typeof vi.fn>;
    verifyRefreshToken: ReturnType<typeof vi.fn>;
    tryVerifyRefreshToken: ReturnType<typeof vi.fn>;
    listSessions: ReturnType<typeof vi.fn>;
    revokeSession: ReturnType<typeof vi.fn>;
    revokeSessions: ReturnType<typeof vi.fn>;
  };

  const createdAt = new Date('2026-03-20T00:00:00.000Z');

  const prisma: PrismaMock = {
    user: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };

  const jwtService: JwtServiceMock = {
    signAsync: vi.fn(),
    verifyAsync: vi.fn(),
  };

  const appConfigService: AppConfigServiceMock = {
    frontendOrigin: 'https://vehicle-vault-eight.vercel.app',
    isProduction: false,
    jwtRefreshExpiresIn: '30d',
    jwtRefreshSecret: 'refresh-secret',
  };

  const mailService: MailServiceMock = {
    isConfigured: false,
    sendPasswordResetEmail: vi.fn(),
    sendVerificationEmail: vi.fn(),
  };

  const tokenService: TokenServiceMock = {
    issueEmailVerification: vi.fn(),
    consumeEmailVerification: vi.fn(),
    issuePasswordReset: vi.fn(),
    consumePasswordReset: vi.fn(),
    startSession: vi.fn(),
    rotateSession: vi.fn(),
    verifyRefreshToken: vi.fn(),
    tryVerifyRefreshToken: vi.fn(),
    listSessions: vi.fn(),
    revokeSession: vi.fn(),
    revokeSessions: vi.fn(),
  };

  const auditService = {
    track: vi.fn().mockResolvedValue(undefined),
    anonymiseForUser: vi.fn().mockResolvedValue(undefined),
  };

  const passwordResetExpiresAt = new Date('2026-03-20T00:30:00.000Z');

  // Unlimited by default, as under test; the throttling tests say otherwise.
  const rateLimit = {
    hit: vi.fn(),
  };

  let service: AuthService;

  beforeEach(() => {
    vi.clearAllMocks();
    appConfigService.isProduction = false;
    mailService.isConfigured = false;
    mailService.sendPasswordResetEmail.mockResolvedValue(undefined);
    mailService.sendVerificationEmail.mockResolvedValue(undefined);
    tokenService.issueEmailVerification.mockResolvedValue({
      token: 'verification-token',
      url: 'https://vehicle-vault-eight.vercel.app/verify-email?token=verification-token',
      expiresAt: new Date('2026-03-27T00:00:00.000Z'),
    });
    tokenService.consumeEmailVerification.mockResolvedValue({
      id: 'user-1',
      email: 'atharva@example.com',
      name: 'Atharva',
    });
    tokenService.issuePasswordReset.mockResolvedValue({
      token: 'reset-token',
      url: 'https://vehicle-vault-eight.vercel.app/reset-password?token=reset-token',
      expiresAt: passwordResetExpiresAt,
    });
    tokenService.consumePasswordReset.mockResolvedValue({
      id: 'user-1',
      email: 'atharva@example.com',
      name: 'Atharva',
    });
    tokenService.startSession.mockResolvedValue({
      sessionId: 'session-1',
      refreshToken: 'refresh-token',
    });
    tokenService.rotateSession.mockImplementation(async (_userId: string, sessionId: string) => ({
      sessionId,
      refreshToken: 'refresh-token',
    }));
    tokenService.tryVerifyRefreshToken.mockResolvedValue(null);
    tokenService.listSessions.mockResolvedValue([]);
    tokenService.revokeSession.mockResolvedValue(true);
    tokenService.revokeSessions.mockResolvedValue(0);
    auditService.track.mockResolvedValue(undefined);
    rateLimit.hit.mockReturnValue({ limited: false });
    service = new AuthService(
      prisma as never,
      jwtService as never,
      appConfigService as never,
      mailService as never,
      tokenService as never,
      auditService as never,
      rateLimit as never,
      productEvents as never,
    );
  });

  it('registers a user with normalized data and returns access and refresh tokens', async () => {
    prisma.user.create = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      createdAt,
      updatedAt: createdAt,
    });
    jwtService.signAsync.mockResolvedValueOnce('access-token');

    const result = await service.register({
      name: '  Atharva  ',
      email: '  ATHARVA@example.com ',
      password: 'password123',
    });

    expect(prisma.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: 'Atharva',
        email: 'atharva@example.com',
        emailVerified: false,
      }),
    });
    expect(prisma.user.create.mock.calls[0]?.[0]?.data).not.toHaveProperty(
      'emailVerificationTokenHash',
    );
    expect(result.verificationEmail).toBe('sent');
    expect(prisma.user.create.mock.calls[0]?.[0]?.data.passwordHash).not.toBe('password123');
    expect(tokenService.issueEmailVerification).toHaveBeenCalledWith('user-1');
    expect(mailService.sendVerificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'atharva@example.com',
        name: 'Atharva',
        verificationUrl:
          'https://vehicle-vault-eight.vercel.app/verify-email?token=verification-token',
      }),
    );
    // A sign-up is a new session; the access token names it.
    expect(tokenService.startSession).toHaveBeenCalledWith('user-1', {
      userAgent: null,
      location: null,
    });
    expect(jwtService.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'user-1', sid: 'session-1' }),
    );
    expect(result).toEqual({
      accessToken: 'access-token',
      verificationEmail: 'sent',
      refreshToken: 'refresh-token',
      user: {
        id: 'user-1',
        name: 'Atharva',
        email: 'atharva@example.com',
        role: 'user',
        allowedCatalogSources: [],
        emailVerified: false,
        emailVerificationDueAt: '2026-03-27T00:00:00.000Z',
      },
    });
    expect(productEvents.record).toHaveBeenCalledWith(prisma, {
      name: 'account_created',
      userId: 'user-1',
      properties: { method: 'password' },
    });
  });

  it('records a verified email once the token is spent, and not before', async () => {
    tokenService.consumeEmailVerification.mockResolvedValue({ id: 'user-1' });

    await service.verifyEmail({ token: 'a'.repeat(64) });

    expect(productEvents.record).toHaveBeenCalledWith(prisma, {
      name: 'email_verified',
      userId: 'user-1',
    });
  });

  it('records nothing when the verification token is rejected', async () => {
    tokenService.consumeEmailVerification.mockRejectedValue(new Error('spent'));

    await expect(service.verifyEmail({ token: 'a'.repeat(64) })).rejects.toThrow('spent');

    expect(productEvents.record).not.toHaveBeenCalled();
  });

  it('attributes a sign-up from a catalog page to the catalog and its model', async () => {
    prisma.user.create = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      createdAt,
      updatedAt: createdAt,
    });
    jwtService.signAsync.mockResolvedValueOnce('access-token');

    await service.register({
      name: 'Atharva',
      email: 'atharva@example.com',
      password: 'password123',
      catalogModel: 'city',
    });

    expect(productEvents.record).toHaveBeenCalledWith(prisma, {
      name: 'account_created',
      userId: 'user-1',
      properties: { method: 'password', source: 'catalog', catalogModel: 'city' },
    });
    // Attribution only: nothing about it is stored on the account.
    expect(prisma.user.create.mock.calls[0]?.[0]?.data).not.toHaveProperty('catalogModel');
  });

  it('refuses a catalog model that is not a slug', async () => {
    await expect(
      service.register({
        name: 'Atharva',
        email: 'atharva@example.com',
        password: 'password123',
        catalogModel: 'someone@example.com',
      }),
    ).rejects.toThrow();

    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(productEvents.record).not.toHaveBeenCalled();
  });

  it('still registers when the verification email cannot be delivered', async () => {
    prisma.user.create = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      createdAt,
      updatedAt: createdAt,
    });
    jwtService.signAsync.mockResolvedValueOnce('access-token');
    mailService.sendVerificationEmail.mockRejectedValueOnce(
      new ServiceUnavailableException('Email delivery is not configured.'),
    );

    const result = await service.register({
      name: 'Atharva',
      email: 'atharva@example.com',
      password: 'password123',
    });

    expect(result.accessToken).toBe('access-token');
    expect(result.user.emailVerified).toBe(false);
    // The web leads with Resend instead of saying the mail was sent.
    expect(result.verificationEmail).toBe('failed');
  });

  it('answers before a slow mail provider does and reports the mail as pending', async () => {
    prisma.user.create = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      createdAt,
      updatedAt: createdAt,
    });
    jwtService.signAsync.mockResolvedValueOnce('access-token');
    // A provider that never answers: an SMTP handshake left hanging.
    mailService.sendVerificationEmail.mockReturnValueOnce(new Promise(() => undefined));
    (service as unknown as { verificationEmailWaitMs: number }).verificationEmailWaitMs = 20;

    const result = await service.register({
      name: 'Atharva',
      email: 'atharva@example.com',
      password: 'password123',
    });

    expect(result.accessToken).toBe('access-token');
    expect(result.verificationEmail).toBe('pending');
  });

  it('returns conflict for duplicate emails on register', async () => {
    prisma.user.create = vi.fn().mockRejectedValue(
      new PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'vitest',
      }),
    );

    await expect(
      service.register({
        name: 'Atharva',
        email: 'atharva@example.com',
        password: 'password123',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects invalid credentials on login when the email is unknown', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue(null);

    await expect(
      service.login({
        email: 'atharva@example.com',
        password: 'password123',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  describe('login rate limiting', () => {
    const loginFailures = () =>
      auditService.track.mock.calls
        .map(([, input]) => input)
        .filter((input) => input.action === 'auth.login_failed');

    it('counts every attempt by client IP before checking the password', async () => {
      prisma.user.findUnique = vi.fn().mockResolvedValue(null);

      await expect(
        service.login({ email: 'atharva@example.com', password: 'password123' }, '203.0.113.7'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(rateLimit.hit).toHaveBeenCalledWith('login', '203.0.113.7');
    });

    it('refuses a throttled attempt with a 429 and never reaches the password check', async () => {
      rateLimit.hit.mockReturnValue({ limited: true, retryAfterSeconds: 37 });
      prisma.user.findUnique = vi.fn().mockResolvedValue({ id: 'user-1' });

      const error = await service
        .login({ email: 'atharva@example.com', password: 'password123' }, '203.0.113.7')
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RateLimitedException);
      expect((error as RateLimitedException).getStatus()).toBe(429);
      expect((error as RateLimitedException).retryAfterSeconds).toBe(37);
      // Only the id is read, to attribute the audit event — not the password hash.
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'atharva@example.com' },
        select: { id: true },
      });
      expect(tokenService.startSession).not.toHaveBeenCalled();
    });

    it('still records a throttled attempt against the account it was aimed at', async () => {
      rateLimit.hit.mockReturnValue({ limited: true, retryAfterSeconds: 37 });
      prisma.user.findUnique = vi.fn().mockResolvedValue({ id: 'user-1' });

      await service
        .login({ email: '  ATHARVA@example.com ', password: 'password123' }, '203.0.113.7')
        .catch(() => undefined);

      expect(loginFailures()).toEqual([
        expect.objectContaining({
          actorUserId: 'user-1',
          ownerUserId: 'user-1',
          resourceId: 'user-1',
          after: { email: 'atharva@example.com', reason: 'rate_limited' },
        }),
      ]);
    });

    it('records a throttled attempt on an unknown email without inventing an owner', async () => {
      rateLimit.hit.mockReturnValue({ limited: true, retryAfterSeconds: 5 });
      prisma.user.findUnique = vi.fn().mockResolvedValue(null);

      await service
        .login({ email: 'nobody@example.com', password: 'password123' }, '203.0.113.7')
        .catch(() => undefined);

      expect(loginFailures()).toEqual([
        expect.objectContaining({
          actorUserId: null,
          ownerUserId: null,
          after: { email: 'nobody@example.com', reason: 'rate_limited' },
        }),
      ]);
    });

    it('keeps auditing ordinary failed logins when nothing is throttled', async () => {
      const passwordHash = await import('bcryptjs').then(({ hash }) => hash('right-password', 4));
      prisma.user.findUnique = vi.fn().mockResolvedValue({
        id: 'user-1',
        email: 'atharva@example.com',
        passwordHash,
      });

      await expect(
        service.login({ email: 'atharva@example.com', password: 'wrong-password' }, '203.0.113.7'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(loginFailures()).toEqual([
        expect.objectContaining({
          after: { email: 'atharva@example.com', reason: 'bad_password' },
        }),
      ]);
    });
  });

  it('logs in a user with a valid password and rotates refresh state', async () => {
    const passwordHash = await import('bcryptjs').then(({ hash }) => hash('password123', 12));

    prisma.user.findUnique = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      passwordHash,
      createdAt,
      updatedAt: createdAt,
    });
    jwtService.signAsync.mockResolvedValueOnce('access-token');

    const context = {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/120.0 Safari/537.36',
      location: 'Pune, India',
    };
    const result = await service.login(
      {
        email: '  ATHARVA@example.com ',
        password: 'password123',
      },
      '203.0.113.9',
      context,
    );

    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: {
        email: 'atharva@example.com',
      },
    });
    // Another device's session is left alone: this sign-in starts its own.
    expect(tokenService.startSession).toHaveBeenCalledWith('user-1', context);
    expect(tokenService.revokeSessions).not.toHaveBeenCalled();
    expect(auditService.track).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        action: 'auth.login_succeeded',
        after: { email: 'atharva@example.com', device: 'Chrome on macOS', location: 'Pune, India' },
      }),
    );
    expect(result.accessToken).toBe('access-token');
    expect(result.refreshToken).toBe('refresh-token');
  });

  it('refreshes the session via TokenService.verifyRefreshToken and rotates the refresh credential', async () => {
    tokenService.verifyRefreshToken.mockResolvedValue({
      user: {
        id: 'user-1',
        name: 'Atharva',
        email: 'atharva@example.com',
        createdAt,
        updatedAt: createdAt,
      },
      sessionId: 'session-7',
      isReplay: false,
    });
    jwtService.signAsync.mockResolvedValueOnce('next-access-token');
    tokenService.rotateSession.mockResolvedValueOnce({
      sessionId: 'session-7',
      refreshToken: 'next-refresh-token',
    });

    const result = await service.refresh({
      refreshToken: 'current-refresh-token',
    });

    expect(tokenService.verifyRefreshToken).toHaveBeenCalledWith('current-refresh-token');
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    // The same session, its token rotated: no new session per refresh.
    expect(tokenService.rotateSession).toHaveBeenCalledWith(
      'user-1',
      'session-7',
      {
        userAgent: null,
        location: null,
      },
      { refreshToken: 'current-refresh-token', isReplay: false },
    );
    expect(tokenService.startSession).not.toHaveBeenCalled();
    expect(jwtService.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({ sid: 'session-7' }),
    );
    expect(result).toEqual({
      accessToken: 'next-access-token',
      refreshToken: 'next-refresh-token',
      user: {
        id: 'user-1',
        name: 'Atharva',
        email: 'atharva@example.com',
        role: 'user',
        allowedCatalogSources: [],
        emailVerified: false,
        emailVerificationDueAt: '2026-03-27T00:00:00.000Z',
      },
    });
  });

  it('rejects refresh when TokenService.verifyRefreshToken throws', async () => {
    tokenService.verifyRefreshToken.mockRejectedValueOnce(
      new UnauthorizedException('Invalid refresh token.'),
    );

    await expect(
      service.refresh({
        refreshToken: 'current-refresh-token',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tokenService.rotateSession).not.toHaveBeenCalled();
  });

  it("signs out this device's session on logout, and no other", async () => {
    tokenService.tryVerifyRefreshToken.mockResolvedValueOnce({
      user: {
        id: 'user-1',
        name: 'Atharva',
        email: 'atharva@example.com',
        createdAt,
        updatedAt: createdAt,
      },
      sessionId: 'session-3',
    });

    await expect(
      service.logout({
        refreshToken: 'current-refresh-token',
      }),
    ).resolves.toBeUndefined();

    expect(tokenService.tryVerifyRefreshToken).toHaveBeenCalledWith('current-refresh-token');
    expect(tokenService.revokeSession).toHaveBeenCalledWith('user-1', 'session-3');
    expect(tokenService.revokeSessions).not.toHaveBeenCalled();
  });

  it('silently no-ops on logout when TokenService rejects the refresh token', async () => {
    tokenService.tryVerifyRefreshToken.mockResolvedValueOnce(null);

    await expect(
      service.logout({
        refreshToken: 'bogus-token',
      }),
    ).resolves.toBeUndefined();

    expect(tokenService.revokeSession).not.toHaveBeenCalled();
  });

  it('delegates issuance to TokenService and returns the preview token outside production', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      createdAt,
      updatedAt: createdAt,
    });

    const result = await service.requestPasswordReset({
      email: ' ATHARVA@example.com ',
    });

    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: {
        email: 'atharva@example.com',
      },
    });
    expect(tokenService.issuePasswordReset).toHaveBeenCalledWith('user-1');
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(result).toEqual({
      accepted: true,
      previewToken: 'reset-token',
      expiresAt: passwordResetExpiresAt.toISOString(),
    });
    expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('sends a real password reset email in production using the TokenService url', async () => {
    appConfigService.isProduction = true;
    mailService.isConfigured = true;
    prisma.user.findUnique = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      createdAt,
      updatedAt: createdAt,
    });

    const result = await service.requestPasswordReset({
      email: 'atharva@example.com',
    });

    expect(result).toEqual({
      accepted: true,
    });
    expect(tokenService.issuePasswordReset).toHaveBeenCalledWith('user-1');
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledWith({
      email: 'atharva@example.com',
      name: 'Atharva',
      resetUrl: 'https://vehicle-vault-eight.vercel.app/reset-password?token=reset-token',
      expiresAt: passwordResetExpiresAt,
    });
  });

  it('fails password reset requests in production when email delivery is not configured', async () => {
    appConfigService.isProduction = true;
    mailService.isConfigured = false;

    await expect(
      service.requestPasswordReset({
        email: 'atharva@example.com',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('returns a generic password reset acceptance when the email does not exist', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue(null);

    await expect(
      service.requestPasswordReset({
        email: 'missing@example.com',
      }),
    ).resolves.toEqual({
      accepted: true,
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('consumes the reset token via TokenService and signs out every session', async () => {
    prisma.user.update = vi.fn().mockResolvedValue(undefined);

    const result = await service.resetPassword({
      token: 'valid-reset-token',
      password: 'updated-password123',
    });

    expect(tokenService.consumePasswordReset).toHaveBeenCalledWith('valid-reset-token');
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: {
        id: 'user-1',
      },
      data: {
        passwordHash: expect.any(String),
      },
    });
    expect(tokenService.revokeSessions).toHaveBeenCalledWith('user-1');
    expect(prisma.user.update.mock.calls[0]?.[0]?.data.passwordHash).not.toBe(
      'updated-password123',
    );
    expect(result).toEqual({
      reset: true,
    });
  });

  it('rejects password reset when TokenService rejects the token', async () => {
    tokenService.consumePasswordReset.mockRejectedValueOnce(
      new UnauthorizedException('Invalid or expired password reset token.'),
    );

    await expect(
      service.resetPassword({
        token: 'invalid-token',
        password: 'updated-password123',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('delegates email verification to TokenService.consumeEmailVerification', async () => {
    await expect(service.verifyEmail({ token: 'verification-token' })).resolves.toEqual({
      verified: true,
    });

    expect(tokenService.consumeEmailVerification).toHaveBeenCalledWith('verification-token');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('returns accepted=true silently when resendVerification targets an unknown email', async () => {
    mailService.isConfigured = true;
    prisma.user.findUnique = vi.fn().mockResolvedValue(null);

    await expect(service.resendVerification({ email: 'unknown@example.com' })).resolves.toEqual({
      accepted: true,
      delivered: true,
    });

    expect(tokenService.issueEmailVerification).not.toHaveBeenCalled();
    expect(mailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('returns accepted=true silently when resendVerification targets an already-verified user', async () => {
    mailService.isConfigured = true;
    prisma.user.findUnique = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      emailVerified: true,
      createdAt,
      updatedAt: createdAt,
    });

    await expect(service.resendVerification({ email: 'atharva@example.com' })).resolves.toEqual({
      accepted: true,
      delivered: true,
    });

    expect(tokenService.issueEmailVerification).not.toHaveBeenCalled();
    expect(mailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('issues a fresh verification token and sends mail on resendVerification', async () => {
    mailService.isConfigured = true;
    prisma.user.findUnique = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      emailVerified: false,
      createdAt,
      updatedAt: createdAt,
    });

    await expect(service.resendVerification({ email: ' ATHARVA@example.com ' })).resolves.toEqual({
      accepted: true,
      delivered: true,
    });

    expect(tokenService.issueEmailVerification).toHaveBeenCalledWith('user-1');
    expect(mailService.sendVerificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'atharva@example.com',
        name: 'Atharva',
        verificationUrl:
          'https://vehicle-vault-eight.vercel.app/verify-email?token=verification-token',
      }),
    );
  });

  it('says no link went out, and issues none, when mail is not configured', async () => {
    mailService.isConfigured = false;
    prisma.user.findUnique = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      emailVerified: false,
      createdAt,
      updatedAt: createdAt,
    });

    await expect(service.resendVerification({ email: 'atharva@example.com' })).resolves.toEqual({
      accepted: true,
      delivered: false,
    });
    // The same answer whether or not the address has an account.
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(tokenService.issueEmailVerification).not.toHaveBeenCalled();
    expect(mailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('returns the authenticated user from getMe', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      createdAt,
      updatedAt: createdAt,
    });

    await expect(service.getMe('user-1')).resolves.toEqual({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      role: 'user',
      allowedCatalogSources: [],
      emailVerified: false,
      emailVerificationDueAt: '2026-03-27T00:00:00.000Z',
    });
  });

  it('gives a verified user no verification deadline', async () => {
    prisma.user.findUnique = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      emailVerified: true,
      createdAt,
      updatedAt: createdAt,
    });

    await expect(service.getMe('user-1')).resolves.toMatchObject({
      emailVerified: true,
      emailVerificationDueAt: null,
    });
  });

  describe('updateProfile', () => {
    const record = {
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      role: 'user',
      emailVerified: true,
      allowedCatalogSources: [],
      createdAt,
      updatedAt: createdAt,
    };

    it('stores the trimmed name and records the change with the old one', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ ...record });
      prisma.user.update.mockResolvedValueOnce({ ...record, name: 'Atharva M' });

      const user = await service.updateProfile('user-1', { name: '  Atharva M ' });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { name: 'Atharva M' },
      });
      expect(user.name).toBe('Atharva M');
      expect(auditService.track).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'auth.profile_updated',
          before: { name: 'Atharva' },
          after: { name: 'Atharva M' },
        }),
      );
    });

    it('writes nothing when the name did not change', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ ...record });

      await service.updateProfile('user-1', { name: 'Atharva' });

      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(auditService.track).not.toHaveBeenCalled();
    });
  });

  describe('changePassword', () => {
    const record = {
      id: 'user-1',
      name: 'Atharva',
      email: 'atharva@example.com',
      role: 'user',
      emailVerified: true,
      allowedCatalogSources: [],
      createdAt,
      updatedAt: createdAt,
    };

    it('checks the current password, stores the new one, and rotates the refresh token', async () => {
      const passwordHash = await hash('old-password-1', 4);
      prisma.user.findUnique.mockResolvedValueOnce({ ...record, passwordHash });
      prisma.user.update.mockResolvedValueOnce({ ...record });
      jwtService.signAsync.mockResolvedValueOnce('access-token');

      const response = await service.changePassword(
        'user-1',
        { currentPassword: 'old-password-1', newPassword: 'new-password-2' },
        'session-this',
      );

      const data = prisma.user.update.mock.calls[0]![0].data as { passwordHash: string };
      expect(await compare('new-password-2', data.passwordHash)).toBe(true);
      // Every other device is signed out; this one carries on, rotated.
      expect(tokenService.revokeSessions).toHaveBeenCalledWith('user-1', 'session-this');
      expect(tokenService.rotateSession).toHaveBeenCalledWith(
        'user-1',
        'session-this',
        {
          userAgent: null,
          location: null,
        },
        undefined,
      );
      expect(tokenService.startSession).not.toHaveBeenCalled();
      expect(response).toMatchObject({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
      });
      expect(auditService.track).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'auth.password_changed',
          after: { firstPassword: false },
        }),
      );
    });

    it('refuses a wrong current password with a 400, changing nothing', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({
        ...record,
        passwordHash: await hash('old-password-1', 4),
      });

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'nope',
          newPassword: 'new-password-2',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(tokenService.startSession).not.toHaveBeenCalled();
    });

    it('lets an account with no password set its first one', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ ...record, passwordHash: null });
      prisma.user.update.mockResolvedValueOnce({ ...record });
      jwtService.signAsync.mockResolvedValueOnce('access-token');

      await service.changePassword('user-1', { newPassword: 'first-password-1' });

      expect(prisma.user.update).toHaveBeenCalledTimes(1);
      expect(auditService.track).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ after: { firstPassword: true } }),
      );
    });

    it('holds a new password to the same length rules as sign-up', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ ...record, passwordHash: null });

      await expect(service.changePassword('user-1', { newPassword: 'short' })).rejects.toThrow();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('getSecurity', () => {
    it('says whether there is a password and which providers are linked', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({
        passwordHash: null,
        oauthAccounts: [{ provider: 'google' }, { provider: 'google' }],
      });

      await expect(service.getSecurity('user-1')).resolves.toEqual({
        hasPassword: false,
        oauthProviders: ['google'],
      });
    });
  });

  describe('sessions', () => {
    const THIS = '11111111-1111-4111-8111-111111111111';
    const OLD = '22222222-2222-4222-8222-222222222222';
    const at = new Date('2026-09-25T10:00:00.000Z');
    const rows = [
      {
        id: THIS,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Mobile Safari/604.1',
        location: 'Pune, Maharashtra, India',
        createdAt: at,
        lastActiveAt: at,
      },
      { id: OLD, userAgent: null, location: null, createdAt: at, lastActiveAt: at },
    ];

    it('lists them in words, with no token, and marks the one asking', async () => {
      tokenService.listSessions.mockResolvedValueOnce(rows);

      await expect(service.listSessions('user-1', THIS)).resolves.toEqual([
        {
          id: THIS,
          device: 'Safari on iPhone',
          location: 'Pune, Maharashtra, India',
          createdAt: at.toISOString(),
          lastActiveAt: at.toISOString(),
          current: true,
        },
        {
          id: OLD,
          device: null,
          location: null,
          createdAt: at.toISOString(),
          lastActiveAt: at.toISOString(),
          current: false,
        },
      ]);
    });

    it('signs one out and audits it', async () => {
      tokenService.listSessions.mockResolvedValueOnce(rows);

      await expect(service.revokeSession('user-1', OLD, THIS)).resolves.toEqual({ revoked: true });
      expect(tokenService.revokeSession).toHaveBeenCalledWith('user-1', OLD);
      expect(auditService.track).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'auth.session_revoked',
          after: { sessionId: OLD, device: null, location: null, current: false },
        }),
      );
    });

    it("404s a session that is not the user's, and audits nothing", async () => {
      tokenService.listSessions.mockResolvedValueOnce(rows);

      await expect(service.revokeSession('user-1', 'someone-elses', THIS)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(tokenService.revokeSession).not.toHaveBeenCalled();
      expect(auditService.track).not.toHaveBeenCalled();
    });

    it('signs out every other session and audits how many', async () => {
      tokenService.revokeSessions.mockResolvedValueOnce(2);

      await expect(service.revokeOtherSessions('user-1', THIS)).resolves.toEqual({
        revoked: 2,
      });
      expect(tokenService.revokeSessions).toHaveBeenCalledWith('user-1', THIS);
      expect(auditService.track).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ action: 'auth.other_sessions_revoked', after: { count: 2 } }),
      );
    });

    it('refuses to sign out "the others" for a token that names no session', async () => {
      await expect(service.revokeOtherSessions('user-1', null)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(tokenService.revokeSessions).not.toHaveBeenCalled();
    });
  });
});
