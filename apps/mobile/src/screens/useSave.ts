import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Alert } from 'react-native';

import { reportError } from '../lib/sentry';
import { useSync } from '../state/account';

type Work = Parameters<ReturnType<typeof useSync>['change']>[0];

/** Runs one change to the phone's store at a time, then `after`, or says it was not saved. */
export function useSave() {
  const { change } = useSync();
  const [isSaving, setIsSaving] = useState(false);

  const save = async (work: Work, after?: () => void) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await change(work);
      void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(
        () => undefined,
      );
      if (after) after();
      else setIsSaving(false);
    } catch (error) {
      reportError('save', error);
      setIsSaving(false);
      Alert.alert(
        'Not saved',
        'This phone could not store it. Check that it has free space, then try again.',
      );
    }
  };
  return { isSaving, save };
}
