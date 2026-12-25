import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '../components/Button';
import { Choice } from '../components/Choice';
import { Field } from '../components/Field';
import { Notice } from '../components/Notice';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { messageOf } from '../lib/api/errors';
import { type CatalogName, suggestions } from '../lib/catalog';
import { newId } from '../lib/id';
import {
  emptyVehicle,
  FUEL_TYPES,
  readVehicleForm,
  VEHICLE_TYPES,
  type VehicleFormErrors,
  type VehicleFormValues,
} from '../lib/vehicleForm';
import type { RootParams } from '../navigation/types';
import { useCatalog, useSync } from '../state/account';

/** Adds a vehicle, straight on the server: the one record that is not kept to send later. */
export function AddVehicleScreen({ navigation }: NativeStackScreenProps<RootParams, 'AddVehicle'>) {
  const { addVehicle } = useSync();
  // One id for the whole form, so that trying again never adds it twice.
  const [id] = useState(newId);
  const [values, setValues] = useState<VehicleFormValues>(emptyVehicle);
  const [errors, setErrors] = useState<VehicleFormErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const makes = useCatalog(values.vehicleType);
  const make = makes.find(({ name }) => name.toLowerCase() === values.make.trim().toLowerCase());
  const models = useCatalog(values.vehicleType, make?.name ?? '');

  const set = (changes: Partial<VehicleFormValues>) => {
    setValues((current) => ({ ...current, ...changes }));
    const cleared = Object.keys(changes).map((name) => [name, undefined]);
    setErrors((current) => ({ ...current, ...Object.fromEntries(cleared) }));
  };
  const field = (name: Exclude<keyof VehicleFormValues, 'vehicleType' | 'fuelType'>) => ({
    value: values[name],
    onChangeText: (value: string) => set({ [name]: value }),
    error: errors[name],
    testID: name,
  });

  const submit = async () => {
    const read = readVehicleForm(values);
    if ('errors' in read) return setErrors(read.errors);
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
      <Field
        label="Registration number"
        autoCapitalize="characters"
        autoCorrect={false}
        hint="As on the plate, like MH 12 AB 1234"
        {...field('registrationNumber')}
      />
      <Choice
        label="Type"
        options={VEHICLE_TYPES}
        value={values.vehicleType}
        onChange={(vehicleType) => set({ vehicleType })}
      />
      <Field label="Make" autoCapitalize="words" autoCorrect={false} {...field('make')} />
      <Suggestions
        label="Makes that match"
        names={values.make.trim() ? suggestions(makes, values.make) : []}
        onPick={({ name }) => set({ make: name })}
      />
      <Field label="Model" autoCapitalize="words" autoCorrect={false} {...field('model')} />
      <Suggestions
        label="Models that match"
        names={suggestions(models, values.model)}
        // The catalog has it under one type, which may not be the one picked.
        onPick={({ name, vehicleType }) => set({ model: name, vehicleType })}
      />
      <Field label="Year" keyboardType="number-pad" maxLength={4} {...field('year')} />
      <Choice
        label="Fuel"
        options={FUEL_TYPES}
        value={values.fuelType}
        onChange={(fuelType) => set({ fuelType })}
      />
      <Field label="Odometer" unit="km" keyboardType="number-pad" {...field('odometer')} />
      <Field
        label="Nickname"
        autoCapitalize="words"
        hint="Optional. Shown instead of the make and model"
        {...field('nickname')}
      />
    </Screen>
  );
}

function Suggestions({
  label,
  names,
  onPick,
}: {
  label: string;
  names: CatalogName[];
  onPick: (name: CatalogName) => void;
}) {
  if (names.length === 0) return null;
  return (
    <Choice
      label={label}
      options={names.map(({ name }) => ({ value: name, label: name }))}
      value=""
      onChange={(picked) => onPick(names.find(({ name }) => name === picked)!)}
    />
  );
}
