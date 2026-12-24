import { getContentUriAsync } from 'expo-file-system/legacy';
import { startActivityAsync } from 'expo-intent-launcher';

const READ_PERMISSION = 1;

/** Shows a file in the phone's own viewer, which may read this one file and no other. */
export async function openFile(uri: string, mimeType: string): Promise<void> {
  await startActivityAsync('android.intent.action.VIEW', {
    data: await getContentUriAsync(uri),
    type: mimeType,
    flags: READ_PERMISSION,
  });
}
