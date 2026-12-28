import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import {
  CreateVehicleInviteSchema,
  type VehicleInvite,
  type VehicleInviteCreated,
  type VehicleMember,
  VehicleRole,
} from '@vehicle-vault/shared';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, Share, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Choice } from '../components/Choice';
import { Field } from '../components/Field';
import { Notice } from '../components/Notice';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { radius, usePalette } from '../components/theme';
import { messageOf } from '../lib/api/errors';
import type { LocalVehicle } from '../lib/db/localStore';
import { shortDate, vehicleName } from '../lib/format';
import { inviteMessage, ROLES, type SharedRole, Sharing } from '../lib/sharing';
import type { RootParams } from '../navigation/types';
import { useSync, useVehicle } from '../state/account';

const ROLE_OPTIONS: { value: SharedRole; label: string }[] = [
  { value: VehicleRole.Viewer, label: ROLES[VehicleRole.Viewer].label },
  { value: VehicleRole.Editor, label: ROLES[VehicleRole.Editor].label },
];

const sendLink = ({ acceptUrl }: VehicleInviteCreated) =>
  Share.share({ message: inviteMessage(acceptUrl) });

type Report = { setFailure: (failure: string | null) => void; refetch: () => Promise<unknown> };

/** Runs one change at a time for the card that asks, then shows what the server has. */
function useWork({ setFailure, refetch }: Report) {
  const [isWorking, setIsWorking] = useState(false);
  const run = async <Result,>(work: () => Promise<Result>, after?: (result: Result) => void) => {
    if (isWorking) return;
    setIsWorking(true);
    setFailure(null);
    try {
      const result = await work();
      after?.(result);
    } catch (error) {
      setFailure(messageOf(error));
    }
    // After a failure too: a change whose answer was lost may still have been made.
    await refetch();
    setIsWorking(false);
  };
  return { isWorking, run };
}

/** Who can see a vehicle, and for its owner, inviting them and taking them off again. */
export function SharingScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootParams, 'Sharing'>) {
  const { data: vehicle } = useVehicle(route.params.vehicleId);
  if (vehicle === undefined) return null;
  if (!vehicle || vehicle.accessLost) {
    return (
      <Screen>
        <Text>This vehicle was deleted, or is no longer shared with you.</Text>
      </Screen>
    );
  }
  return <People vehicle={vehicle} onLeft={() => navigation.popToTop()} />;
}

function People({ vehicle, onLeft }: { vehicle: LocalVehicle; onLeft: () => void }) {
  const palette = usePalette();
  const { account, sync } = useSync();
  const isOwner = vehicle.role === VehicleRole.Owner;
  const sharing = useMemo(
    () => new Sharing(account.client, vehicle.id),
    [account.client, vehicle.id],
  );
  // Asked for again each time the screen opens: others change these too.
  const people = useQuery({
    queryKey: ['people', vehicle.id],
    queryFn: () => sharing.people(),
    staleTime: 0,
  });
  const invites = useQuery({
    queryKey: ['invites', vehicle.id],
    queryFn: () => sharing.invites(),
    staleTime: 0,
    enabled: isOwner,
  });
  const [failure, setFailure] = useState<string | null>(null);

  const refetch = () => Promise.all([people.refetch(), isOwner ? invites.refetch() : null]);
  const report: Report = { setFailure, refetch };
  const { isWorking, run } = useWork(report);

  const leave = (self: VehicleMember) =>
    Alert.alert(`Leave ${vehicleName(vehicle)}?`, 'You need a new invite to see it again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () =>
          void run(
            () => sharing.remove(self.id),
            () => {
              void sync();
              onLeft();
            },
          ),
      },
    ]);

  const loadError = people.error ?? invites.error;
  const self = people.data?.find((person) => person.isSelf);

  return (
    <Screen refreshControl={<RefreshControl refreshing={false} onRefresh={() => void refetch()} />}>
      <Text variant="title" accessibilityRole="header">
        Sharing
      </Text>
      <Text tone="fg2">{vehicleName(vehicle)}</Text>
      {failure ? <Notice tone="late">{failure}</Notice> : null}
      {loadError && !failure ? (
        <Notice
          tone="late"
          actions={
            <Button kind="secondary" onPress={() => void refetch()}>
              Try again
            </Button>
          }
        >
          {messageOf(loadError)}
        </Notice>
      ) : null}
      {people.isPending ? <ActivityIndicator color={palette.brand} /> : null}

      {people.data?.map((person) => (
        <Person
          key={person.id}
          person={person}
          report={report}
          sharing={
            isOwner && !person.isSelf && person.role !== VehicleRole.Owner ? sharing : undefined
          }
        />
      ))}

      {invites.data?.map((invite) => (
        <Invite key={invite.id} invite={invite} report={report} sharing={sharing} />
      ))}

      {isOwner && people.data ? <InviteForm report={report} sharing={sharing} /> : null}
      {self && self.role !== VehicleRole.Owner ? (
        <Button kind="danger" busy={isWorking} onPress={() => leave(self)}>
          Leave this vehicle
        </Button>
      ) : null}
    </Screen>
  );
}

function Person({
  person,
  report,
  sharing,
}: {
  person: VehicleMember;
  report: Report;
  /** Only for someone the user may change. */
  sharing?: Sharing;
}) {
  const palette = usePalette();
  const { isWorking, run } = useWork(report);
  const confirmRemove = () =>
    Alert.alert(`Remove ${person.name}?`, 'They stop seeing this vehicle straight away.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => void run(async () => sharing?.remove(person.id)),
      },
    ]);

  return (
    <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.line }]}>
      <View>
        <Text variant="strong">{person.isSelf ? `${person.name} (you)` : person.name}</Text>
        <Text variant="small" tone="fg3">
          {person.email}
        </Text>
        <Text variant="small" tone="fg2">
          {sharing ? ROLES[person.role].detail : ROLES[person.role].label}
        </Text>
      </View>
      {sharing ? (
        <>
          <Choice
            label={`What ${person.name} can do`}
            options={ROLE_OPTIONS}
            value={person.role as SharedRole}
            onChange={(role) => {
              if (role !== person.role) void run(() => sharing.setRole(person.id, role));
            }}
          />
          <Button kind="danger" busy={isWorking} onPress={confirmRemove}>
            {`Remove ${person.name}`}
          </Button>
        </>
      ) : null}
    </View>
  );
}

function Invite({
  invite,
  report,
  sharing,
}: {
  invite: VehicleInvite;
  report: Report;
  sharing: Sharing;
}) {
  const palette = usePalette();
  const { isWorking, run } = useWork(report);
  const sendNewLink = () =>
    run(
      () => sharing.renewInvite(invite.id),
      (renewed) => void sendLink(renewed),
    );
  return (
    <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.line }]}>
      <View>
        <Text variant="strong">{invite.email}</Text>
        <Text variant="small" tone="fg2">
          {`Invited · ${ROLES[invite.role].label} · Ends ${shortDate(invite.expiresAt)}`}
        </Text>
        <Text variant="small" tone="fg3">
          A new link replaces the last one.
        </Text>
      </View>
      <Button kind="secondary" busy={isWorking} onPress={() => void sendNewLink()}>
        Send a new link
      </Button>
      <Button
        kind="danger"
        busy={isWorking}
        onPress={() => void run(() => sharing.cancelInvite(invite.id))}
      >
        Cancel invite
      </Button>
    </View>
  );
}

function InviteForm({ report, sharing }: { report: Report; sharing: Sharing }) {
  const { isWorking, run } = useWork(report);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<SharedRole>(VehicleRole.Viewer);
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<VehicleInviteCreated | null>(null);

  const submit = () => {
    const input = CreateVehicleInviteSchema.safeParse({ email: email.trim(), role });
    if (!input.success) return setError('Enter their email address.');
    setError(undefined);
    setCreated(null);
    void run(
      () => sharing.invite(input.data),
      (invited) => {
        setCreated(invited);
        setEmail('');
      },
    );
  };

  return (
    <View style={styles.form}>
      <Text variant="strong" accessibilityRole="header">
        Invite someone
      </Text>
      <Field
        label="Their email"
        testID="invite-email"
        value={email}
        onChangeText={setEmail}
        error={error}
        hint="They need to sign in with this address."
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        keyboardType="email-address"
      />
      <Choice label="What they can do" options={ROLE_OPTIONS} value={role} onChange={setRole} />
      <Text variant="small" tone="fg3">
        {ROLES[role].detail}
      </Text>
      <Button busy={isWorking} onPress={submit}>
        Invite
      </Button>
      {created ? (
        <Notice
          tone="info"
          actions={<Button onPress={() => void sendLink(created)}>Send the link</Button>}
        >
          {created.emailSent
            ? `Email sent to ${created.invite.email}. You can also send them the link yourself.`
            : `No email went out. Send ${created.invite.email} the link yourself.`}
        </Notice>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 12 },
  form: { gap: 12 },
});
