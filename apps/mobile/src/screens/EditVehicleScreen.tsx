import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { VehicleRole } from '@vehicle-vault/shared';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { canEdit } from '../lib/access';
import { messageOf } from '../lib/api/errors';
import type { LocalVehicle } from '../lib/db/localStore';
import { vehicleName } from '../lib/format';
import { readVehicleForm, vehicleChanges, vehicleValues } from '../lib/vehicleForm';
import type { RootParams } from '../navigation/types';
import { useSync, useVehicle } from '../state/account';
import { useVehicleForm, VehicleFields } from './VehicleFields';

/** Changes what a vehicle is, straight on the server, as adding one does. */
export function EditVehicleScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootParams, 'EditVehicle'>) {
  const { data: vehicle } = useVehicle(route.params.vehicleId);
  if (vehicle === undefined) return null;
  if (!vehicle || !canEdit(vehicle)) {
    return (
      <Screen>
        <Text>You can no longer change this vehicle.</Text>
      </Screen>
    );
  }
  return (
    <EditForm
      vehicle={vehicle}
      onDone={() => navigation.goBack()}
      onDeleted={() => navigation.popToTop()}
    />
  );
}

function EditForm({
  vehicle,
  onDone,
  onDeleted,
}: {
  vehicle: LocalVehicle;
  onDone: () => void;
  onDeleted: () => void;
}) {
  const { editVehicle, deleteVehicle } = useSync();
  // As it was when the form opened: what differs from that is what the user changed.
  const [before] = useState(vehicle);
  const form = useVehicleForm(vehicleValues(before));
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    const read = readVehicleForm(form.values);
    if ('errors' in read) return form.setErrors(read.errors);
    const changes = vehicleChanges(before, read.vehicle);
    if (Object.keys(changes).length === 0) return onDone();
    setIsSaving(true);
    setFailure(null);
    try {
      await editVehicle(vehicle.id, changes);
      onDone();
    } catch (error) {
      setFailure(`Not saved. ${messageOf(error)}`);
      setIsSaving(false);
    }
  };

  const remove = async () => {
    setIsSaving(true);
    setFailure(null);
    try {
      await deleteVehicle(vehicle.id);
      onDeleted();
    } catch (error) {
      setFailure(`Not deleted. ${messageOf(error)}`);
      setIsSaving(false);
    }
  };

  const askToRemove = () =>
    Alert.alert(
      `Delete ${vehicleName(before)}?`,
      'Its fill-ups, services, reminders and papers go too, for everyone it is shared with. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void remove() },
      ],
    );

  return (
    <Screen
      footer={
        <View style={{ gap: 12 }}>
          {failure ? <Notice tone="late">{failure}</Notice> : null}
          <Button onPress={() => void submit()} busy={isSaving}>
            Save
          </Button>
        </View>
      }
    >
      <Text tone="fg2">Changing these details needs the internet.</Text>
      <VehicleFields form={form} />
      {vehicle.role === VehicleRole.Owner ? (
        <Button kind="danger" busy={isSaving} onPress={askToRemove}>
          Delete this vehicle
        </Button>
      ) : null}
    </Screen>
  );
}
