import { openDatabaseAsync } from 'expo-sqlite';

import { LocalStore } from './localStore';
import { openFileStore } from './phoneFileStore';

const stores = new Map<string, Promise<LocalStore>>();

/**
 * One database and one folder per account, so what one person has not sent yet
 * can never go out under, or be shown to, someone else who signs in on the same
 * phone.
 *
 * And one store per database. Expo hands out the same connection each time, so a
 * second store, after a quick sign-out and sign-in say, would begin a
 * transaction inside the first one's.
 */
export function openStore(userId: string): Promise<LocalStore> {
  let store = stores.get(userId);
  if (!store) {
    store = open(userId);
    stores.set(userId, store);
    // Not kept if it failed: the next try starts afresh.
    store.catch(() => stores.delete(userId));
  }
  return store;
}

async function open(userId: string) {
  const [db, files] = await Promise.all([
    openDatabaseAsync(`vv-${userId}.db`),
    openFileStore(userId),
  ]);
  return LocalStore.open(db, files);
}
