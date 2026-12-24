import { deleteAsync, downloadAsync } from 'expo-file-system/legacy';

import { ApiError, OfflineError } from './errors';

export type Download = (url: string, toUri: string, token: string) => Promise<void>;

/** Fetches a file straight to disk. Leaves nothing behind unless all of it came. */
export const download: Download = async (url, toUri, token) => {
  let result: Awaited<ReturnType<typeof downloadAsync>>;
  try {
    result = await downloadAsync(url, toUri, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    await deleteAsync(toUri, { idempotent: true });
    throw new OfflineError();
  }
  // A page where a paper should be is a hotel's sign-in, not our API talking.
  const isPage = result.mimeType?.startsWith('text/html') ?? false;
  if (result.status === 200 && !isPage) return;
  await deleteAsync(toUri, { idempotent: true });
  if (isPage) throw new OfflineError();
  throw new ApiError(result.status, 'The file could not be downloaded.');
};
