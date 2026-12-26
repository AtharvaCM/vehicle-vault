import { Alert } from 'react-native';

import type { NewFile } from '../lib/db/files';
import type { LocalStore } from '../lib/db/localStore';
import { reportError } from '../lib/sentry';

/**
 * Adds the file that came with a record saved just before. Its failing must not read as
 * nothing having been saved: saving again would add the record twice.
 */
export async function addSharedFile(store: LocalStore, ownerId: string, file?: NewFile | null) {
  if (!file) return;
  try {
    await store.files.add(ownerId, file);
  } catch (error) {
    reportError('shared', error);
    Alert.alert('File not added', 'The details are saved, but not the file. Add it again here.');
  }
}
