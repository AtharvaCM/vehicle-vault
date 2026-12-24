import {
  cacheDirectory,
  deleteAsync,
  documentDirectory,
  makeDirectoryAsync,
  moveAsync,
  readDirectoryAsync,
} from 'expo-file-system/legacy';

import type { FileStore } from './fileStore';

/** One folder per account, in the app's private storage: no other app can read it. */
export async function openFileStore(userId: string): Promise<FileStore> {
  const folder = `${documentDirectory}papers-${userId}/`;
  await makeDirectoryAsync(folder, { intermediates: true });
  return {
    keep: (name, fromUri) => moveAsync({ from: fromUri, to: folder + name }),
    remove: (name) => deleteAsync(folder + name, { idempotent: true }),
    names: () => readDirectoryAsync(folder),
    uri: (name) => folder + name,
    temporaryUri: (name) => `${cacheDirectory}download-${name}`,
  };
}
