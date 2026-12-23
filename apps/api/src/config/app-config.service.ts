import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { DEFAULT_APP_PORT, DEFAULT_FRONTEND_ORIGIN } from '../common/constants/app.constants';
import type { RateLimitBucket, RateLimitPolicy } from '../common/rate-limit/rate-limit.types';
import type { NodeEnv } from '../common/types/node-env.type';

@Injectable()
export class AppConfigService {
  constructor(private readonly configService: ConfigService) {}

  get port() {
    return this.configService.get<number>('app.port') ?? DEFAULT_APP_PORT;
  }

  get frontendOrigins() {
    return this.configService.get<string[]>('app.frontendOrigins') ?? [DEFAULT_FRONTEND_ORIGIN];
  }

  get frontendOrigin() {
    return this.frontendOrigins[0] ?? DEFAULT_FRONTEND_ORIGIN;
  }

  get frontendOriginPattern() {
    return this.configService.get<RegExp | null>('app.frontendOriginPattern') ?? null;
  }

  /**
   * Where this API answers from on the public internet, including the `/api`
   * prefix — e.g. `https://vehiclevault.example/api`. Distinct from
   * `frontendOrigin`: the web app is deployed separately and cannot serve the
   * endpoints a mail client needs to reach.
   *
   * Null when unset, and alert email is withheld rather than sent without a
   * working unsubscribe link. Nothing sensible can be derived here — the two
   * origins have no relationship — so guessing would mean mailing an opt-out
   * that leads nowhere.
   */
  get apiPublicUrl() {
    return this.configService.get<string | null>('app.apiPublicUrl') ?? null;
  }

  get trustProxy(): boolean | number | string {
    return this.configService.get<boolean | number | string>('app.trustProxy') ?? false;
  }

  get rateLimitEnabled(): boolean {
    return this.configService.get<boolean>('app.rateLimitEnabled') ?? true;
  }

  get rateLimits(): Record<RateLimitBucket, RateLimitPolicy> {
    return this.configService.get<Record<RateLimitBucket, RateLimitPolicy>>('app.rateLimits')!;
  }

  get adminEmails() {
    return this.configService.get<string[]>('app.adminEmails') ?? [];
  }

  get attachmentStorageBackend() {
    return this.configService.get<'local' | 'supabase'>('app.attachmentStorageBackend') ?? 'local';
  }

  get attachmentLocalStoragePath() {
    return this.configService.get<string>('app.attachmentLocalStoragePath') ?? 'uploads';
  }

  get databaseUrl() {
    return (
      this.configService.get<string>('app.databaseUrl') ??
      'postgresql://postgres:postgres@localhost:5432/vehicle_vault?schema=public'
    );
  }

  get mailFrom() {
    return this.configService.get<string>('app.mailFrom') ?? null;
  }

  get mailReplyTo() {
    return this.configService.get<string>('app.mailReplyTo') ?? null;
  }

  get supabaseUrl() {
    return this.configService.get<string>('app.supabaseUrl') ?? null;
  }

  get supabaseServiceRoleKey() {
    return this.configService.get<string>('app.supabaseServiceRoleKey') ?? null;
  }

  get supabaseStorageBucket() {
    return (
      this.configService.get<string>('app.supabaseStorageBucket') ?? 'vehicle-vault-attachments'
    );
  }

  get smtpHost() {
    return this.configService.get<string>('app.smtpHost') ?? null;
  }

  get smtpPass() {
    return this.configService.get<string>('app.smtpPass') ?? null;
  }

  get smtpPort() {
    return this.configService.get<number>('app.smtpPort') ?? 587;
  }

  get smtpSecure() {
    return this.configService.get<boolean>('app.smtpSecure') ?? false;
  }

  get smtpUrl() {
    return this.configService.get<string>('app.smtpUrl') ?? null;
  }

  get smtpUser() {
    return this.configService.get<string>('app.smtpUser') ?? null;
  }

  get jwtSecret() {
    return this.configService.get<string>('app.jwtSecret') ?? 'vehicle-vault-dev-secret';
  }

  get jwtExpiresIn() {
    return this.configService.get<string>('app.jwtExpiresIn') ?? '7d';
  }

  get jwtRefreshSecret() {
    return (
      this.configService.get<string>('app.jwtRefreshSecret') ?? 'vehicle-vault-dev-refresh-secret'
    );
  }

  get jwtRefreshExpiresIn() {
    return this.configService.get<string>('app.jwtRefreshExpiresIn') ?? '30d';
  }

  /** How long a replaced refresh token still works, in seconds. 0 turns it off. */
  get jwtRefreshGraceSeconds() {
    return this.configService.get<number>('app.jwtRefreshGraceSeconds') ?? 600;
  }

  /**
   * Client ids a phone's Google ID token may be made out to. Android asks for a
   * token for the *web* client, so that one is always among them.
   */
  get googleIdTokenAudiences(): string[] {
    const native = this.configService.get<string[]>('app.oauthGoogleNativeClientIds') ?? [];
    return this.oauthGoogleClientId ? [this.oauthGoogleClientId, ...native] : native;
  }

  get oauthGoogleClientId() {
    return this.configService.get<string | null>('app.oauthGoogleClientId') ?? null;
  }

  get oauthGoogleClientSecret() {
    return this.configService.get<string | null>('app.oauthGoogleClientSecret') ?? null;
  }

  get oauthGoogleCallbackUrl() {
    return this.configService.get<string | null>('app.oauthGoogleCallbackUrl') ?? null;
  }

  get oauthGithubClientId() {
    return this.configService.get<string | null>('app.oauthGithubClientId') ?? null;
  }

  get oauthGithubClientSecret() {
    return this.configService.get<string | null>('app.oauthGithubClientSecret') ?? null;
  }

  get oauthGithubCallbackUrl() {
    return this.configService.get<string | null>('app.oauthGithubCallbackUrl') ?? null;
  }

  get oauthFrontendRedirectUrl() {
    return (
      this.configService.get<string | null>('app.oauthFrontendRedirectUrl') ??
      `${this.frontendOrigin.replace(/\/$/, '')}/auth/oauth-callback`
    );
  }

  get isGoogleOAuthConfigured() {
    return Boolean(
      this.oauthGoogleClientId && this.oauthGoogleClientSecret && this.oauthGoogleCallbackUrl,
    );
  }

  get isGithubOAuthConfigured() {
    return Boolean(
      this.oauthGithubClientId && this.oauthGithubClientSecret && this.oauthGithubCallbackUrl,
    );
  }

  get nodeEnv(): NodeEnv {
    return this.configService.get<NodeEnv>('app.nodeEnv') ?? 'development';
  }

  get isProduction() {
    return this.nodeEnv === 'production';
  }

  get geminiApiKey(): string | undefined {
    return this.configService.get<string>('GEMINI_API_KEY');
  }

  get geminiModel() {
    return this.configService.get<string>('app.geminiModel') ?? 'gemini-2.5-flash';
  }

  /**
   * Error reporting is off unless a DSN is set. GlitchTip speaks the Sentry
   * protocol, so this is the same knob for either backend.
   */
  get sentryDsn(): string | undefined {
    return this.configService.get<string>('SENTRY_DSN');
  }

  get vapidPublicKey(): string | undefined {
    return this.configService.get<string>('VAPID_PUBLIC_KEY');
  }

  get vapidPrivateKey(): string | undefined {
    return this.configService.get<string>('VAPID_PRIVATE_KEY');
  }

  get vapidSubject(): string {
    return this.configService.get<string>('VAPID_SUBJECT') ?? 'mailto:no-reply@vehiclevault.app';
  }

  get maintenanceAlertCron() {
    return this.configService.get<string>('MAINTENANCE_ALERT_CRON') ?? '0 6 * * *';
  }

  get smtpConfig() {
    return {
      host: this.configService.get<string>('SMTP_HOST'),
      port: this.configService.get<number>('SMTP_PORT', 587),
      user: this.configService.get<string>('SMTP_USER'),
      pass: this.configService.get<string>('SMTP_PASS'),
      from: this.configService.get<string>('SMTP_FROM', 'no-reply@middle-earth.in'),
    };
  }
}
