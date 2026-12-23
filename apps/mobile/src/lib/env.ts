const read = (value: string | undefined) => value?.trim() || undefined;

/** Expo inlines `process.env.EXPO_PUBLIC_*` at build time, so each is named in full. */
export const sentryDsn = read(process.env.EXPO_PUBLIC_SENTRY_DSN);
export const googleWebClientId = read(process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID);

const configuredApiUrl = read(process.env.EXPO_PUBLIC_API_BASE_URL);

/**
 * The API, without a trailing slash. In development it falls back to the API on
 * this computer as an emulator sees it; a release build without one fails at
 * once instead of talking to a server nobody chose.
 */
export function apiBaseUrl(): string {
  const url = configuredApiUrl ?? (__DEV__ ? 'http://10.0.2.2:3001/api' : undefined);
  if (!url) throw new Error('EXPO_PUBLIC_API_BASE_URL is not set for this build.');
  return url.replace(/\/+$/, '');
}
