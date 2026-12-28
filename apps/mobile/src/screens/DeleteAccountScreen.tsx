import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { type AccountDeletionCheck, AccountDeletionCheckSchema } from '@vehicle-vault/shared';
import { useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';

import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { ListRow } from '../components/ListRow';
import { Notice } from '../components/Notice';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { usePalette } from '../components/theme';
import { messageOf } from '../lib/api/errors';
import type { RootParams } from '../navigation/types';
import { useAccountState, useSync, useSyncStatus } from '../state/account';
import { changesWords } from './syncMessage';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What deleting the account takes with it, what stands in the way, and doing it. */
export function DeleteAccountScreen({
  navigation,
}: NativeStackScreenProps<RootParams, 'DeleteAccount'>) {
  const palette = usePalette();
  const { account } = useSync();
  const check = useQuery({
    queryKey: ['account-deletion'],
    queryFn: async () =>
      AccountDeletionCheckSchema.parse(await account.client.call('/auth/me/deletion')),
    // What stands in the way changes: a vehicle no longer shared, a new sign-in.
    staleTime: 0,
  });

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        Delete your account
      </Text>
      <Text tone="fg2">{account.user.email}</Text>
      {check.isPending ? <ActivityIndicator color={palette.brand} /> : null}
      {check.error ? (
        <Notice
          tone="late"
          actions={
            <Button kind="secondary" onPress={() => void check.refetch()}>
              Try again
            </Button>
          }
        >
          {messageOf(check.error)}
        </Notice>
      ) : check.data?.sharedVehicles.length ? (
        <>
          <Text>
            Other people use some of your vehicles. Stop sharing them first, or hand them over on
            the website.
          </Text>
          {check.data.sharedVehicles.map((vehicle) => (
            <ListRow
              key={vehicle.id}
              title={vehicle.label}
              lines={[
                {
                  words: `Shared with ${count(vehicle.otherMembers, 'person', 'people')}`,
                  tone: 'fg2',
                },
              ]}
              onPress={() => navigation.navigate('Sharing', { vehicleId: vehicle.id })}
            />
          ))}
          <Button kind="secondary" busy={check.isFetching} onPress={() => void check.refetch()}>
            Check again
          </Button>
        </>
      ) : check.data ? (
        <Confirm check={check.data} />
      ) : null}
    </Screen>
  );
}

function Confirm({ check }: { check: AccountDeletionCheck }) {
  const { deleteAccount } = useAccountState();
  const { data: status } = useSyncStatus();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [failure, setFailure] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const remove = async () => {
    setIsDeleting(true);
    setFailure(null);
    try {
      // The sign-in screen takes this one's place, so there is nothing left here to reset.
      await deleteAccount(check.hasPassword ? password : undefined);
    } catch (caught) {
      setFailure(messageOf(caught));
      setIsDeleting(false);
    }
  };

  const ask = () => {
    if (check.hasPassword && !password) return setError('Enter your password to confirm.');
    setError(undefined);
    Alert.alert('Delete your account now?', 'Everything in it goes at once. No one can undo it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove() },
    ]);
  };

  return (
    <>
      <Text>
        {`This removes ${count(check.vehicleCount, 'vehicle', 'vehicles')} with all fill-ups, services, reminders and papers, ${count(check.fileCount, 'stored file', 'stored files')}, and your sign-in on every device.`}
      </Text>
      {status?.unsent ? (
        <Text>{`${changesWords(status.unsent, status.onlyFillUps)} on this phone, not sent yet, go too.`}</Text>
      ) : null}
      <Text tone="fg2">
        It happens at once and cannot be undone. To keep a copy, download your data from Settings on
        the website first.
      </Text>
      {check.needsFreshSignIn ? (
        <Notice tone="soon">
          To confirm it is you, sign out, sign in again, and come back here within 15 minutes.
        </Notice>
      ) : (
        <>
          {check.hasPassword ? (
            <Field
              label="Password"
              testID="delete-password"
              value={password}
              onChangeText={setPassword}
              error={error}
              autoCapitalize="none"
              autoComplete="current-password"
              secureTextEntry
            />
          ) : null}
          {failure ? <Notice tone="late">{`Not deleted. ${failure}`}</Notice> : null}
          <Button kind="danger" busy={isDeleting} onPress={ask}>
            Delete my account
          </Button>
        </>
      )}
    </>
  );
}
