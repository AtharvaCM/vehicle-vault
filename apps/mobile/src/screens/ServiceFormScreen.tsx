import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Choice } from '../components/Choice';
import { DateField } from '../components/DateField';
import { Field } from '../components/Field';
import { Notice } from '../components/Notice';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { canEdit } from '../lib/access';
import type { NewFile } from '../lib/db/files';
import type { LocalVehicle } from '../lib/db/localStore';
import type { LocalReminder } from '../lib/db/reminderRow';
import type { LocalService } from '../lib/db/serviceRow';
import { dayAsUtc, kilometres, vehicleName } from '../lib/format';
import { newId } from '../lib/id';
import {
  emptyService,
  readServiceForm,
  type ServiceFormErrors,
  serviceFormFrom,
  type ServiceFormValues,
} from '../lib/serviceForm';
import { serviceAskedFor, serviceOptions } from '../lib/services';
import type { RootParams } from '../navigation/types';
import { useReminder, useService, useVehicle } from '../state/account';
import { addSharedFile } from './addSharedFile';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'ServiceForm'>;

export function ServiceFormScreen({ route, navigation }: Props) {
  const { vehicleId, serviceId, reminderId, file } = route.params;
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: service } = useService(serviceId);
  const { data: reminder } = useReminder(reminderId);
  const title = serviceId ? 'Edit service' : 'Add a service';
  useLayoutEffect(() => navigation.setOptions({ title }), [navigation, title]);

  if (vehicle === undefined || service === undefined || reminder === undefined) return null;
  if (!vehicle || !canEdit(vehicle) || (serviceId && !service)) {
    return (
      <Screen>
        <Text>
          {vehicle && canEdit(vehicle)
            ? 'This service was deleted.'
            : 'You can no longer add to this vehicle.'}
        </Text>
      </Screen>
    );
  }
  return (
    <ServiceForm
      vehicle={vehicle}
      service={service ?? undefined}
      reminder={reminder ?? undefined}
      file={file}
      navigation={navigation}
    />
  );
}

function ServiceForm({
  vehicle,
  service,
  reminder,
  file,
  navigation,
}: {
  vehicle: LocalVehicle;
  service?: LocalService;
  /** What this service is done for. */
  reminder?: LocalReminder;
  /** To go with a new service. */
  file?: NewFile;
  navigation: Props['navigation'];
}) {
  const { isSaving, save } = useSave();
  const [values, setValues] = useState<ServiceFormValues>(() =>
    service
      ? serviceFormFrom(service)
      : emptyService(dayAsUtc(new Date()), reminder && serviceAskedFor(reminder)),
  );
  const [errors, setErrors] = useState<ServiceFormErrors>({});
  const [showAll, setShowAll] = useState(false);

  const set = <Name extends keyof ServiceFormValues>(
    name: Name,
    value: ServiceFormValues[Name],
  ) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };
  const field = (name: Exclude<keyof ServiceFormValues, 'category' | 'date' | 'nextDueDate'>) => ({
    value: values[name],
    onChangeText: (value: string) => set(name, value),
    error: errors[name],
    testID: name,
  });

  const submit = () => {
    const read = readServiceForm(values, service);
    if ('errors' in read) return setErrors(read.errors);
    if (service) {
      return void save(
        (store) => store.services.edit(service.id, read.entry),
        () => navigation.goBack(),
      );
    }
    const id = newId();
    const reminderId = reminder?.completedAt === null ? reminder.id : null;
    // On to the service itself, which is where the photo of its bill is added.
    return void save(
      async (store) => {
        await store.services.add(id, vehicle.id, { ...read.entry, reminderId });
        await addSharedFile(store, id, file);
      },
      () => navigation.replace('Service', { serviceId: id }),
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

      {file ? <Notice tone="info">{`${file.name} is added with this service.`}</Notice> : null}
      {reminder?.completedAt === null ? (
        <Notice tone="info">{`Saving this marks “${reminder.title}” as done.`}</Notice>
      ) : null}

      <Choice
        label="What was done"
        options={serviceOptions(vehicle.vehicleType, values.category, showAll)}
        value={values.category}
        onChange={(category) => set('category', category)}
      />
      {showAll ? null : (
        <Button kind="secondary" onPress={() => setShowAll(true)}>
          More kinds of work
        </Button>
      )}
      <DateField
        label="Date"
        value={values.date}
        maximumDate={new Date()}
        onChange={(value) => set('date', value)}
      />
      <Field
        label="Odometer"
        unit="km"
        keyboardType="number-pad"
        hint={`Last reading ${kilometres(vehicle.latestOdometer)}`}
        {...field('odometer')}
      />
      <Field
        label="Total on the bill"
        unit="₹"
        keyboardType="decimal-pad"
        {...field('totalCost')}
      />
      <Field label="Workshop" autoCapitalize="words" {...field('workshop')} />
      <DateField
        label="Next service due on"
        value={values.nextDueDate}
        onChange={(value) => set('nextDueDate', value)}
        onClear={() => set('nextDueDate', null)}
      />
      <Field
        label="Or due at"
        unit="km"
        keyboardType="number-pad"
        hint="With either, a reminder is added when this phone syncs"
        {...field('nextDueOdometer')}
      />
      <Field label="Notes" multiline {...field('notes')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  vehicle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flexShrink: 1 },
});
