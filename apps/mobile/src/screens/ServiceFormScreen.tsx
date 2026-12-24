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
import { serviceOptions } from '../lib/services';
import type { RootParams } from '../navigation/types';
import { useService, useVehicle } from '../state/account';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'ServiceForm'>;

export function ServiceFormScreen({ route, navigation }: Props) {
  const { vehicleId, serviceId } = route.params;
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: service } = useService(serviceId);
  const title = serviceId ? 'Edit service' : 'Add a service';
  useLayoutEffect(() => navigation.setOptions({ title }), [navigation, title]);

  if (vehicle === undefined || service === undefined) return null;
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
  return <ServiceForm vehicle={vehicle} service={service ?? undefined} navigation={navigation} />;
}

function ServiceForm({
  vehicle,
  service,
  navigation,
}: {
  vehicle: LocalVehicle;
  service?: LocalService;
  navigation: Props['navigation'];
}) {
  const { isSaving, save } = useSave();
  const [values, setValues] = useState<ServiceFormValues>(() =>
    service ? serviceFormFrom(service) : emptyService(dayAsUtc(new Date())),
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
    return void save(
      (store) =>
        service
          ? store.services.edit(service.id, read.entry)
          : store.services.add(newId(), vehicle.id, read.entry),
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
