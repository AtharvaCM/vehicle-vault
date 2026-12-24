import { openDatabaseAsync } from 'expo-sqlite';

import { LocalStore } from './localStore';
import { openFileStore } from './phoneFileStore';

/**
 * One database and one folder per account, so what one person has not sent yet
 * can never go out under, or be shown to, someone else who signs in on the same
 * phone.
 */
export async function openStore(userId: string): Promise<LocalStore> {
  const [db, files] = await Promise.all([
    openDatabaseAsync(`vv-${userId}.db`),
    openFileStore(userId),
  ]);
  return LocalStore.open(db, files);
}
