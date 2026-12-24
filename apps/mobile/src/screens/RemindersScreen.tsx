import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RefreshControl, View } from 'react-native';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { ListRow } from '../components/ListRow';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { usePalette } from '../components/theme';
import { canEdit } from '../lib/access';
import { openReminders } from '../lib/due';
import { shortDate } from '../lib/format';
import type { RootParams } from '../navigation/types';
import { useReminders, useSync, useVehicle } from '../state/account';
import { recordStatus } from './recordStatus';

/** A vehicle's reminders: those to come, most pressing first, then those done. */
export function RemindersScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootParams, 'Reminders'>) {
  const { vehicleId } = route.params;
  const palette = usePalette();
  const { isSyncing, sync } = useSync();
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: reminders } = useReminders(vehicleId);
  if (vehicle === undefined || reminders === undefined) return null;
  if (vehicle === null) {
    return (
      <Screen>
        <Text>This vehicle was deleted, or is no longer shared with you.</Text>
      </Screen>
    );
  }

  const open = openReminders(reminders, vehicle.latestOdometer);
  const done = reminders.filter(({ completedAt }) => completedAt !== null);
  const show = (reminderId: string) => () => navigation.navigate('Reminder', { reminderId });

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={isSyncing} onRefresh={() => void sync()} />}
      footer={
        canEdit(vehicle) ? (
          <Button
            icon={<Icon name="plus" size={20} color={palette.onBrand} />}
            onPress={() => navigation.navigate('ReminderForm', { vehicleId })}
          >
            Add a reminder
          </Button>
        ) : undefined
      }
    >
      <View style={{ gap: 8 }}>
        <Text variant="title" accessibilityRole="header">
          Reminders
        </Text>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>
      {open.length === 0 ? <Text tone="fg2">Nothing to come for this vehicle.</Text> : null}
      {open.map(({ reminder, due }) => (
        <ListRow
          key={reminder.id}
          title={reminder.title}
          lines={[{ words: due.words, tone: due.tone }, recordStatus(reminder)]}
          onPress={show(reminder.id)}
        />
      ))}
      {done.length ? (
        <Text variant="heading" accessibilityRole="header">
          Done
        </Text>
      ) : null}
      {done.map((reminder) => (
        <ListRow
          key={reminder.id}
          title={reminder.title}
          lines={[
            { words: `Done on ${shortDate(reminder.completedAt!)}`, tone: 'fg3' },
            recordStatus(reminder),
          ]}
          onPress={show(reminder.id)}
        />
      ))}
    </Screen>
  );
}
