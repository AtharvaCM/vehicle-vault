import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { messageOf } from '../lib/api/errors';
import { newId } from '../lib/id';
import { emptyVehicle, readVehicleForm } from '../lib/vehicleForm';
import type { RootParams } from '../navigation/types';
import { useSync } from '../state/account';
import { useVehicleForm, VehicleFields } from './VehicleFields';

/** Adds a vehicle, straight on the server: vehicles are not kept to send later. */
export function AddVehicleScreen({ navigation }: NativeStackScreenProps<RootParams, 'AddVehicle'>) {
  const { addVehicle } = useSync();
  // One id for the whole form, so that trying again never adds it twice.
  const [id] = useState(newId);
  const form = useVehicleForm(emptyVehicle);
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    const read = readVehicleForm(form.values);
    if ('errors' in read) return form.setErrors(read.errors);
    setIsSaving(true);
    setFailure(null);
    try {
      await addVehicle(id, read.vehicle);
      navigation.replace('Vehicle', { vehicleId: id });
    } catch (error) {
      setFailure(messageOf(error));
      setIsSaving(false);
    }
  };

  return (
    <Screen
      footer={
        <View style={{ gap: 12 }}>
          {failure ? <Notice tone="late">{`Not added. ${failure}`}</Notice> : null}
          <Button onPress={() => void submit()} busy={isSaving}>
            Add vehicle
          </Button>
        </View>
      }
    >
      <Text tone="fg2">Adding a vehicle needs the internet. After that it works offline.</Text>
      <VehicleFields form={form} withOdometer />
    </Screen>
  );
}
