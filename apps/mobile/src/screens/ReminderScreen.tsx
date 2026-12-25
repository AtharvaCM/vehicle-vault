import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { reminderSnoozeTarget } from '@vehicle-vault/shared';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { radius, usePalette } from '../components/theme';
import { canEdit } from '../lib/access';
import type { LocalVehicle } from '../lib/db/localStore';
import type { LocalReminder } from '../lib/db/reminderRow';
import { dueOf } from '../lib/due';
import { kilometres, shortDate, vehicleName } from '../lib/format';
import { PAPER_WORDS } from '../lib/papers';
import { repeatWords } from '../lib/reminderForm';
import { serviceAskedFor } from '../lib/services';
import type { RootParams } from '../navigation/types';
import { usePaper, useReminder, useVehicle } from '../state/account';
import { SyncNotice } from './SyncNotice';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'Reminder'>;

export function ReminderScreen({ route, navigation }: Props) {
  const { data: reminder } = useReminder(route.params.reminderId);
  const { data: vehicle } = useVehicle(reminder?.vehicleId ?? '');
  if (reminder === null) {
    return (
      <Screen>
        <Text>This reminder was deleted.</Text>
      </Screen>
    );
  }
  if (!reminder || !vehicle) return null;
  return <ReminderView reminder={reminder} vehicle={vehicle} navigation={navigation} />;
}

const GROUNDS = { late: 'lateTint', soon: 'soonTint', fg2: 'brandTint' } as const;
const INKS = { late: 'late', soon: 'soon', fg2: 'brand' } as const;

/** One reminder: how it stands, and what to do about it. */
function ReminderView({
  reminder,
  vehicle,
  navigation,
}: {
  reminder: LocalReminder;
  vehicle: LocalVehicle;
  navigation: Props['navigation'];
}) {
  const palette = usePalette();
  const { isSaving, save } = useSave();
  const { data: paper } = usePaper(reminder.followsPaperId ?? undefined);
  const { id, completedAt } = reminder;
  const isOpen = completedAt === null;
  const due = dueOf(reminder, vehicle.latestOdometer);
  const repeats = repeatWords(reminder);
  const mayEdit = canEdit(vehicle);

  const complete = () =>
    Alert.alert(
      'Mark as done?',
      repeats ? `${repeats}. The next one is added when this phone syncs.` : undefined,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Done',
          onPress: () =>
            void save(
              (store) =>
                store.reminders.edit(id, { ...reminder, completedAt: new Date().toISOString() }),
              () => navigation.goBack(),
            ),
        },
      ],
    );

  const snooze = (period: 'week' | 'month') => {
    const target = reminderSnoozeTarget(reminder, vehicle.latestOdometer, { period }, new Date());
    if (!target) return;
    const { dueDate, dueOdometer } = target;
    void save(
      (store) =>
        store.reminders.edit(id, {
          ...reminder,
          dueDate: dueDate?.toISOString() ?? null,
          dueOdometer,
        }),
      () => navigation.goBack(),
    );
  };

  const remove = () =>
    Alert.alert('Delete this reminder?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void save(
            (store) => store.reminders.delete(id),
            () => navigation.goBack(),
          ),
      },
    ]);

  const canAct = mayEdit && isOpen && reminder.followsPaperId === null;

  // The server has to know the reminder, as it stands, before a service can answer it.
  const canLog =
    canAct && !reminder.error && !reminder.serverCopy && serviceAskedFor(reminder) !== null;

  return (
    <Screen
      footer={
        canAct ? (
          <Button onPress={complete} busy={isSaving}>
            Mark as done
          </Button>
        ) : undefined
      }
    >
      <Text variant="title" accessibilityRole="header">
        {reminder.title}
      </Text>
      <View style={styles.vehicle}>
        <Text tone="fg2" style={styles.name}>
          {vehicleName(vehicle)}
        </Text>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>
      <View
        style={[
          styles.banner,
          { backgroundColor: isOpen ? palette[GROUNDS[due.tone]] : palette.brandTint },
        ]}
      >
        <Text variant="heading" tone={isOpen ? INKS[due.tone] : 'brand'}>
          {isOpen ? due.words : `Done on ${shortDate(completedAt)}`}
        </Text>
      </View>
      <SyncNotice
        record={reminder}
        theirs={reminder.serverCopy ? described(reminder.serverCopy, vehicle) : ''}
        keep={(store) => store.reminders.edit(id, reminder)}
        undo={(store) => store.reminders.undo(id)}
      />

      {repeats ? <Text>{repeats}</Text> : null}
      {reminder.notes ? <Text selectable>{reminder.notes}</Text> : null}
      {reminder.dueOdometer !== null && isOpen ? (
        <Text tone="fg2">{`Now at ${kilometres(vehicle.latestOdometer)}`}</Text>
      ) : null}

      {paper && isOpen ? (
        <>
          <Text tone="fg2">
            {`Follows the paper: ${PAPER_WORDS[paper.kind].title}. It is done when a newer one is added.`}
          </Text>
          <Button
            kind="secondary"
            onPress={() => navigation.navigate('Paper', { paperId: paper.id })}
          >
            Open the paper
          </Button>
        </>
      ) : null}

      {canLog ? (
        <Button
          kind="secondary"
          onPress={() =>
            navigation.navigate('ServiceForm', { vehicleId: vehicle.id, reminderId: id })
          }
        >
          Log the service
        </Button>
      ) : null}
      {canAct ? (
        <View style={styles.snooze}>
          <Button kind="secondary" busy={isSaving} onPress={() => snooze('week')}>
            Snooze a week
          </Button>
          <Button kind="secondary" busy={isSaving} onPress={() => snooze('month')}>
            Snooze a month
          </Button>
        </View>
      ) : null}
      {mayEdit && isOpen ? (
        <Button
          kind="secondary"
          onPress={() =>
            navigation.navigate('ReminderForm', { vehicleId: vehicle.id, reminderId: id })
          }
        >
          Edit
        </Button>
      ) : null}
      {/* One that was never sent can always be thrown away. */}
      {mayEdit || reminder.isUnsent ? (
        <Button kind="danger" busy={isSaving} onPress={remove}>
          Delete
        </Button>
      ) : null}
    </Screen>
  );
}

function described(theirs: NonNullable<LocalReminder['serverCopy']>, vehicle: LocalVehicle) {
  const state = theirs.completedAt
    ? `Done on ${shortDate(theirs.completedAt)}`
    : dueOf(theirs, vehicle.latestOdometer).words;
  return `${theirs.title}, ${state.charAt(0).toLowerCase()}${state.slice(1)}`;
}

const styles = StyleSheet.create({
  vehicle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flexShrink: 1 },
  banner: { borderRadius: radius.card, padding: 16 },
  snooze: { gap: 8 },
});
