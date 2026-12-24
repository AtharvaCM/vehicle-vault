import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Choice } from '../components/Choice';
import { DateField } from '../components/DateField';
import { Field } from '../components/Field';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { canEdit } from '../lib/access';
import type { LocalVehicle } from '../lib/db/localStore';
import type { LocalReminder } from '../lib/db/reminderRow';
import { kilometres, shortDate, vehicleName } from '../lib/format';
import { newId } from '../lib/id';
import {
  emptyReminder,
  readReminderForm,
  type ReminderFormErrors,
  reminderFormFrom,
  type ReminderFormValues,
  typeOptions,
} from '../lib/reminderForm';
import type { RootParams } from '../navigation/types';
import { useReminder, useVehicle } from '../state/account';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'ReminderForm'>;

export function ReminderFormScreen({ route, navigation }: Props) {
  const { vehicleId, reminderId } = route.params;
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: reminder } = useReminder(reminderId);
  const title = reminderId ? 'Edit reminder' : 'Add a reminder';
  useLayoutEffect(() => navigation.setOptions({ title }), [navigation, title]);

  if (vehicle === undefined || reminder === undefined) return null;
  if (!vehicle || !canEdit(vehicle) || (reminderId && !reminder)) {
    return (
      <Screen>
        <Text>
          {vehicle && canEdit(vehicle)
            ? 'This reminder was deleted.'
            : 'You can no longer add to this vehicle.'}
        </Text>
      </Screen>
    );
  }
  return (
    <ReminderForm vehicle={vehicle} reminder={reminder ?? undefined} navigation={navigation} />
  );
}

function ReminderForm({
  vehicle,
  reminder,
  navigation,
}: {
  vehicle: LocalVehicle;
  reminder?: LocalReminder;
  navigation: Props['navigation'];
}) {
  const { isSaving, save } = useSave();
  const [values, setValues] = useState<ReminderFormValues>(() =>
    reminder ? reminderFormFrom(reminder) : emptyReminder,
  );
  const [errors, setErrors] = useState<ReminderFormErrors>({});
  const followsPaper = Boolean(reminder?.followsPaperId);

  const set = <Name extends keyof ReminderFormValues>(
    name: Name,
    value: ReminderFormValues[Name],
  ) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({
      ...current,
      [name]: undefined,
      // The one message about both: either of the two answers it.
      ...(name === 'dueOdometer' ? { dueDate: undefined } : {}),
    }));
  };
  const field = (name: Exclude<keyof ReminderFormValues, 'type' | 'dueDate'>) => ({
    value: values[name],
    onChangeText: (value: string) => set(name, value),
    error: errors[name],
    testID: name,
  });

  const submit = () => {
    const read = readReminderForm(values, reminder);
    if ('errors' in read) return setErrors(read.errors);
    return void save(
      (store) =>
        reminder
          ? store.reminders.edit(reminder.id, read.entry)
          : store.reminders.add(newId(), vehicle.id, read.entry),
      () => navigation.goBack(),
    );
  };

  return (
    <Screen
      footer={
        <Button onPress={submit} busy={isSaving}>
          Save
        </Button>
      }
    >
      <View style={styles.vehicle}>
        <Text variant="heading" style={styles.name}>
          {vehicleName(vehicle)}
        </Text>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>

      <Field
        label="What for"
        placeholder="Engine oil change"
        autoCapitalize="sentences"
        autoFocus={!reminder}
        {...field('title')}
      />
      {followsPaper ? (
        <Text tone="fg2">
          {`Due ${values.dueDate ? shortDate(values.dueDate) : 'when its paper ends'}. To change that, change its paper.`}
        </Text>
      ) : (
        <>
          <Choice
            label="Type"
            options={typeOptions(reminder?.type ?? values.type)}
            value={values.type}
            onChange={(type) => set('type', type)}
          />
          <DateField
            label="Due date"
            value={values.dueDate}
            onChange={(value) => set('dueDate', value)}
            onClear={() => set('dueDate', null)}
            error={errors.dueDate}
          />
        </>
      )}
      <Field
        label="Or due at"
        unit="km"
        keyboardType="number-pad"
        hint={`Last reading ${kilometres(vehicle.latestOdometer)}`}
        {...field('dueOdometer')}
      />
      <Field
        label="Repeat every (leave empty if it does not)"
        unit="months"
        keyboardType="number-pad"
        {...field('repeatEveryMonths')}
      />
      <Field
        label="Or repeat every"
        unit="km"
        keyboardType="number-pad"
        {...field('repeatEveryKm')}
      />
      <Field label="Notes" multiline {...field('notes')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  vehicle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flexShrink: 1 },
});
