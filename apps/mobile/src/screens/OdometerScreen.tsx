import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';

import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { canEdit } from '../lib/access';
import { kilometres, vehicleName } from '../lib/format';
import { readOdometer } from '../lib/vehicleForm';
import type { RootParams } from '../navigation/types';
import { useVehicle } from '../state/account';
import { useSave } from './useSave';

/** Moves the odometer on by itself, with no fill-up or service to go with it. */
export function OdometerScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootParams, 'Odometer'>) {
  const { vehicleId } = route.params;
  const { data: vehicle } = useVehicle(vehicleId);
  const { isSaving, save } = useSave();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string>();

  if (vehicle === undefined) return null;
  if (!vehicle || !canEdit(vehicle)) {
    return (
      <Screen>
        <Text>You can no longer add to this vehicle.</Text>
      </Screen>
    );
  }

  const submit = () => {
    const read = readOdometer(typed, vehicle.latestOdometer);
    if ('error' in read) return setError(read.error);
    void save(
      (store) => store.setOdometer(vehicle.id, read.reading),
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
      <Text variant="heading">{vehicleName(vehicle)}</Text>
      <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      <Field
        label="Odometer"
        unit="km"
        keyboardType="number-pad"
        autoFocus
        hint={`Last reading ${kilometres(vehicle.latestOdometer)}`}
        value={typed}
        onChangeText={(value) => {
          setTyped(value);
          setError(undefined);
        }}
        error={error}
        testID="odometer"
      />
    </Screen>
  );
}
