import { openDatabaseAsync } from 'expo-sqlite';

import { LocalStore } from './localStore';

/**
 * One file per account, so what one person has not sent yet can never go out
 * under, or be shown to, someone else who signs in on the same phone.
 */
export async function openStore(userId: string): Promise<LocalStore> {
  return LocalStore.open(await openDatabaseAsync(`vv-${userId}.db`));
}
