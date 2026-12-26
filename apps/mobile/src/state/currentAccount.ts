import type { AuthUser } from '@vehicle-vault/shared';

import { clearAlerts, updateAlerts } from '../lib/alerts';
import { download } from '../lib/api/download';
import { SessionClient } from '../lib/api/sessionClient';
import { type Session, sessionStore } from '../lib/auth/session';
import type { LocalStore } from '../lib/db/localStore';
import { openStore } from '../lib/db/openStore';
import { apiBaseUrl } from '../lib/env';
import { reportError } from '../lib/sentry';
import { SyncEngine } from '../lib/sync/syncEngine';
import { clearWidgets, updateWidgets } from '../widget/widgetData';

export type Account = {
  user: AuthUser;
  store: LocalStore;
  client: SessionClient;
  engine: SyncEngine;
};

const SESSION_ENDED = 'Your session has ended. Sign in again to keep syncing.';

/**
 * The one signed-in account of this process, shared by the screens and the
 * background sync. Two clients would each spend the same refresh token, and the
 * server ends a session whose token is used twice.
 */
let current: Promise<Account | null> | null = null;
let onEnded: (message: string) => void = () => undefined;

/** The account signed in on this phone, or null. */
export function currentAccount(): Promise<Account | null> {
  if (!current) {
    const opening = sessionStore.load().then((session) => session && open(session));
    current = opening;
    // Not kept if it failed: that may have been the background's bad moment, not the user's.
    opening.catch(() => {
      if (current === opening) current = null;
    });
  }
  return current;
}

export async function signInAs(session: Session): Promise<Account> {
  await sessionStore.save(session);
  const account = open(session);
  current = account;
  return account;
}

/** Forgets who is signed in. What is in their store is not touched. */
export async function closeAccount(endedMessage: string | null = null): Promise<void> {
  current = Promise.resolve(null);
  await Promise.all([sessionStore.clear(endedMessage), clearWidgets(), clearAlerts()]);
}

/** Calls back when the server ends the session. Returns how to stop. */
export function onSessionEnded(listener: (message: string) => void): () => void {
  onEnded = listener;
  return () => {
    onEnded = () => undefined;
  };
}

/** Brings what is shown outside the app, its widgets and alerts, up to date. */
export async function updateOutside(store: LocalStore): Promise<void> {
  await Promise.all([
    updateWidgets(store).catch((error: unknown) => reportError('widget', error)),
    updateAlerts(store).catch((error: unknown) => reportError('alerts', error)),
  ]);
}

async function open(session: Session): Promise<Account> {
  const store = await openStore(session.user.id);
  const hooks = {
    onRefreshed: sessionStore.save,
    // What is on the phone stays: signing in again picks up where it was.
    onExpired: () => {
      onEnded(SESSION_ENDED);
      closeAccount(SESSION_ENDED).catch((error: unknown) => reportError('session', error));
    },
  };
  const client = new SessionClient(apiBaseUrl(), session, hooks, download);
  const engine = new SyncEngine(client, store, (error) => reportError('sync', error));
  return { user: session.user, store, client, engine };
}
