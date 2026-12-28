import { useState } from 'react';
import { Alert } from 'react-native';

import { ApiError } from '../lib/api/errors';
import type { LocalFile } from '../lib/db/files';
import { openFile } from '../lib/openFile';
import { useSync } from '../state/account';

/** Opens a file in the phone's viewer, or brings it to this phone first. Says so if it cannot. */
export function useFileActions(file: LocalFile) {
  const { fetchFile } = useSync();
  const [isFetching, setIsFetching] = useState(false);

  const open = () => {
    if (!file.uri) return;
    openFile(file.uri, file.mimeType).catch(() =>
      Alert.alert('Cannot open it', 'This phone has no app that shows this kind of file.'),
    );
  };

  const fetch = async () => {
    setIsFetching(true);
    try {
      await fetchFile(file);
    } catch (error) {
      Alert.alert(
        'Not downloaded',
        error instanceof ApiError
          ? 'The server could not send this file. Try again later.'
          : 'Connect to the internet, then try again.',
      );
    }
    setIsFetching(false);
  };

  return { open, fetch, isFetching };
}
