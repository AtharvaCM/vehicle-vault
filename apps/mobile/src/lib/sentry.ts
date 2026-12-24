import * as Sentry from '@sentry/react-native';

import { sentryDsn } from './env';

/**
 * Error reporting, on only when EXPO_PUBLIC_SENTRY_DSN is set, so local work
 * needs no setup and sends nothing.
 */
export function initSentry() {
  if (!sentryDsn) return;

  Sentry.init({
    dsn: sentryDsn,
    sendDefaultPii: false,
    // Request URLs carry vehicle ids and console lines can carry anything.
    beforeBreadcrumb: (breadcrumb) =>
      breadcrumb.category === 'console' || breadcrumb.type === 'http' ? null : breadcrumb,
    tracesSampleRate: 0,
  });
}

/** Reports a handled error under a short label. Never pass what the user typed. */
export function reportError(label: string, error: unknown) {
  // Not console.warn, whose banner would cover the screen a Maestro flow is reading.
  if (__DEV__) console.log(`[${label}]`, error);
  if (!sentryDsn) return;
  Sentry.captureException(error instanceof Error ? error : new Error(`${label}: unknown`), {
    tags: { source: label },
  });
}

export const wrapRoot = sentryDsn ? Sentry.wrap : <T>(component: T): T => component;
