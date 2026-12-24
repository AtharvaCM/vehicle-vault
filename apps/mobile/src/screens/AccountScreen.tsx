import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button } from '../components/Button';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { reportError } from '../lib/sentry';
import { useAccountState, useSync, useSyncStatus } from '../state/account';
import { changesWords, syncMessage } from './syncMessage';

export function AccountScreen() {
  const { signOut } = useAccountState();
  const { account, isSyncing, outcome, sync } = useSync();
  const { data: status } = useSyncStatus();
  const [isLeaving, setIsLeaving] = useState(false);
  const unsent = status?.unsent ?? 0;

  const leave = () => {
    setIsLeaving(true);
    signOut().catch((error: unknown) => {
      reportError('sign-out', error);
      setIsLeaving(false);
    });
  };

  const askToLeave = () =>
    Alert.alert(
      'Sign out?',
      unsent
        ? `${changesWords(unsent, status?.onlyFillUps ?? false)} not sent yet. They stay on this phone, and are sent when you sign in here again as ${account.user.email}.`
        : 'Your vehicles, fill-ups, reminders and papers are removed from this phone. They stay in your account.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: leave },
      ],
    );

  return (
    <Screen padTop>
      <Text variant="title" accessibilityRole="header">
        Account
      </Text>
      <View style={{ gap: 2 }}>
        <Text variant="strong">{account.user.name}</Text>
        <Text tone="fg2">{account.user.email}</Text>
      </View>
      {status ? <Text tone="fg2">{syncMessage({ ...status, outcome, isSyncing })}</Text> : null}
      <Button kind="secondary" onPress={() => void sync()} busy={isSyncing}>
        Sync now
      </Button>
      <Button kind="danger" onPress={askToLeave} busy={isLeaving}>
        Sign out
      </Button>
    </Screen>
  );
}
