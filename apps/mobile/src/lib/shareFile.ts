import { cacheDirectory, copyAsync, deleteAsync } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

/** Characters a file name cannot have, or that would make it a path. */
const UNSAFE = /[\\/:*?"<>|\p{Cc}]/gu;

/** Hands a copy to an app the user picks. A copy, because it goes under its own name. */
export async function shareFile(uri: string, name: string, mimeType: string): Promise<void> {
  const copy = `${cacheDirectory}${encodeURIComponent(name.replace(UNSAFE, '-'))}`;
  // The last one shared under this name. The app it went to may read it after the
  // sheet closes, so it stays until then, or until Android wants the space.
  await deleteAsync(copy, { idempotent: true });
  await copyAsync({ from: uri, to: copy });
  await Sharing.shareAsync(copy, { mimeType, dialogTitle: name });
}
